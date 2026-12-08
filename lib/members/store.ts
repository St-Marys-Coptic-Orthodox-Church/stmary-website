// Member reads and writes against Firestore, through firebase-admin. Every
// function takes the database, so tests can pass one pointed at the emulator.
// The route handlers in app/api/member/ are the only callers on the site.
//
// Members never read Firestore themselves. These functions return only the
// member-safe view from logic.ts, and accept only what logic.ts allows.
//
// Each family has an owner (households/{id}.ownerUid): the first member to
// link, or whoever ownership passed to. See logic.ts for what the owner and
// other members may change.

import { createHash, randomBytes } from "node:crypto";
import {
  FieldValue,
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
  type Transaction,
} from "firebase-admin/firestore";
import {
  applyFamilyEdit,
  claimablePeople,
  cleanJoinRequest,
  cleanNewAdult,
  cleanOnboarding,
  cleanRelationForJoin,
  findEmailMatches,
  findNameMatches,
  findParentHousehold,
  isAdult,
  isLiving,
  isOwner,
  isOwnerRelation,
  memberView,
  MemberError,
  normalizeEmail,
  ownerUid,
  personForUid,
  type Change,
  type GivenName,
  type MemberFamily,
  type StoredHousehold,
  type StoredPerson,
  familyNameOf,
} from "./logic";

export const C = {
  households: "households",
  intake: "directoryIntake",
  /** memberLinks/{uid}: which household and person an account is. A lookup cache; the person's uid is the truth. */
  links: "memberLinks",
  /** memberInvites/{sha256 of the token}: single-use links to join a family. */
  invites: "memberInvites",
  /** memberJoinRequests/{uid}: "my parent is already registered" requests. */
  joinRequests: "memberJoinRequests",
  /** memberTransferRequests/{uid}: an invitee who says they are the head or spouse, waiting for the owner. */
  transfers: "memberTransferRequests",
  /** memberNameMatches/{uid}: "a person in the directory has my name", waiting for that family's owner, or clergy. */
  nameMatches: "memberNameMatches",
  /** memberEvents: links, joins and ownership changes, for clergy to see and undo. */
  events: "memberEvents",
  /** memberChanges: every change a member makes to a family, with who and when. */
  changes: "memberChanges",
} as const;

/** Firestore's error code when a document that must be new already exists. */
const ALREADY_EXISTS = 6;

/** How long an invite link works: one day, so a forwarded link goes stale fast. */
export const INVITE_HOURS = 24;

/** A signed-in member: the Firebase account and its verified email. */
export type Actor = { uid: string; email: string };

type Link = { hid: string; personId: string; household: StoredHousehold; person: StoredPerson };

const NOT_OWNER = "Only the family's account holder can do that.";

async function allHouseholds(db: Firestore) {
  const snap = await db.collection(C.households).get();
  return snap.docs.map((d) => ({ id: d.id, data: d.data() as StoredHousehold }));
}

function displayName(p: StoredPerson | undefined) {
  return [p?.first, p?.last].filter(Boolean).join(" ");
}

function stamp(by: string) {
  return { updatedAt: Timestamp.now(), updatedBy: by.slice(0, 200) };
}

/** The first member to link to a family that has no owner becomes its owner. */
function ownerIfNone(household: StoredHousehold, uid: string) {
  return ownerUid(household) ? {} : { ownerUid: uid };
}

function logChange(tx: Transaction, db: Firestore, entry: { hid: string; actor: Actor; action: string; changes: Change[] }) {
  tx.create(db.collection(C.changes).doc(), {
    hid: entry.hid,
    uid: entry.actor.uid,
    by: entry.actor.email,
    at: Timestamp.now(),
    action: entry.action,
    changes: entry.changes,
  });
}

function logEvent(
  tx: Transaction,
  db: Firestore,
  e: { type: string; actor: Actor; hid: string; person: StoredPerson; by?: string },
) {
  tx.create(db.collection(C.events).doc(), {
    type: e.type,
    uid: e.actor.uid,
    email: e.actor.email,
    hid: e.hid,
    personId: e.person.id,
    name: displayName(e.person),
    by: e.by ?? e.actor.email,
    at: Timestamp.now(),
    undone: false,
  });
}

// ---------------------------------------------------------------------------
// Who is this member?
// ---------------------------------------------------------------------------

/**
 * The household and person linked to this account, or null. The person's uid
 * in the household is what counts: if clergy unlinked them in the CMS, the
 * cached link is dropped; if clergy linked them (say, after onboarding), the
 * cache is filled in.
 */
type Households = Awaited<ReturnType<typeof allHouseholds>>;

/**
 * The account's link, or null. Reads one family when the link is cached;
 * otherwise looks through the directory, using `loadHouseholds` so a caller
 * that needs the directory anyway (linkOnSignIn) reads it only once.
 */
export async function findLink(
  db: Firestore,
  uid: string,
  loadHouseholds: () => Promise<Households> = () => allHouseholds(db),
): Promise<Link | null> {
  const linkRef = db.collection(C.links).doc(uid);
  const link = await linkRef.get();
  if (link.exists) {
    const { hid } = link.data() as { hid: string };
    const h = await db.collection(C.households).doc(hid).get();
    const household = h.data() as StoredHousehold | undefined;
    const person = household && personForUid(household, uid);
    if (household && person) return { hid, personId: person.id, household, person };
    await linkRef.delete();
  }
  for (const { id, data } of await loadHouseholds()) {
    const person = personForUid(data, uid);
    if (person) {
      // First time the website sees this link: clergy made it in the CMS
      // (approving a website sign-up in the intake queue, or editing the
      // family by hand). Note it for clergy like the website's own links, so it
      // shows in Recent links and can be undone there, and, as with every
      // other link, the first member to link becomes the family's owner.
      // `create` fails if another request recorded this link a moment ago,
      // so two requests arriving together leave one notice, not two.
      const at = Timestamp.now();
      const batch = db.batch();
      batch.create(linkRef, { hid: id, personId: person.id, at });
      const owner = ownerIfNone(data, uid);
      if (owner.ownerUid) {
        batch.update(db.collection(C.households).doc(id), owner);
        data.ownerUid = owner.ownerUid;
      }
      batch.create(db.collection(C.events).doc(), {
        type: "linked-intake",
        uid,
        email: normalizeEmail(person.email) ?? "",
        hid: id,
        personId: person.id,
        name: displayName(person),
        by: typeof data.updatedBy === "string" && data.updatedBy ? data.updatedBy : "intake queue",
        at,
        undone: false,
      });
      try {
        await batch.commit();
      } catch (error) {
        if ((error as { code?: number }).code !== ALREADY_EXISTS) throw error;
        return findLink(db, uid); // the other request recorded it
      }
      return { hid: id, personId: person.id, household: data, person };
    }
  }
  return null;
}

export type SignInResult = { status: "member" | "linked" | "onboarding" };

/**
 * Runs after every sign-in. Already linked: nothing to do. Otherwise, if
 * exactly one living adult in the directory has this email, link them (as the
 * owner, if the family has none yet) and leave a notice for clergy.
 * Otherwise, onboarding; and if the sign-in came with a name (Google's), that
 * name is checked against the directory too (see suggestByName).
 */
export async function linkOnSignIn(db: Firestore, actor: Actor, name = ""): Promise<SignInResult> {
  // A new member needs the whole directory twice (an existing link, then an
  // email match); read it once.
  let directory: Promise<Households> | undefined;
  const loadHouseholds = () => (directory ??= allHouseholds(db));
  if (await findLink(db, actor.uid, loadHouseholds)) return { status: "member" };
  const households = await loadHouseholds();
  const matches = findEmailMatches(households, actor.email);
  if (matches.length !== 1) {
    if (name.trim()) await suggestByName(db, actor, name, "google", households);
    return { status: "onboarding" };
  }
  const [{ hid, personId }] = matches;
  const linked = await db.runTransaction(async (tx) => {
    const ref = db.collection(C.households).doc(hid);
    const household = (await tx.get(ref)).data() as StoredHousehold | undefined;
    const linkRef = db.collection(C.links).doc(actor.uid);
    if (!household || (await tx.get(linkRef)).exists) return false;
    const person = household.people?.find((p) => p.id === personId);
    if (!person || person.uid || normalizeEmail(person.email) !== actor.email) return false;
    const people = household.people!.map((p) => (p.id === personId ? { ...p, uid: actor.uid } : p));
    tx.update(ref, { people, familyName: familyNameOf(people), ...ownerIfNone(household, actor.uid), ...stamp(actor.email) });
    tx.set(linkRef, { hid, personId, at: Timestamp.now() });
    logEvent(tx, db, { type: "linked", actor, hid, person });
    logChange(tx, db, { hid, actor, action: "link", changes: [{ personId, field: "uid", from: "", to: "linked by email" }] });
    return true;
  });
  if (!linked && name.trim()) await suggestByName(db, actor, name, "google");
  return { status: linked ? "linked" : "onboarding" };
}

/**
 * Clergy undo a link or join: the person stays, the account comes off. If that
 * account owned the family, the family has no owner until the next member
 * links or clergy pass ownership on.
 */
export async function undoLink(db: Firestore, eventId: string, clergyEmail: string): Promise<void> {
  await db.runTransaction(async (tx) => {
    const eventRef = db.collection(C.events).doc(eventId);
    const event = (await tx.get(eventRef)).data();
    if (!event || event.undone || !event.personId) {
      throw new MemberError("That notice was already undone, or can't be undone.", 404);
    }
    const ref = db.collection(C.households).doc(event.hid);
    const household = (await tx.get(ref)).data() as StoredHousehold | undefined;
    const linkRef = db.collection(C.links).doc(event.uid);
    if (household) {
      const people = (household.people ?? []).map((p) => {
        if (p.id !== event.personId || p.uid !== event.uid) return p;
        const next = { ...p };
        delete next.uid;
        return next;
      });
      tx.update(ref, {
        people,
        familyName: familyNameOf(people),
        ...(household.ownerUid === event.uid ? { ownerUid: FieldValue.delete() } : {}),
        ...stamp(clergyEmail),
      });
    }
    tx.delete(linkRef);
    tx.update(eventRef, { undone: true, undoneBy: clergyEmail, undoneAt: Timestamp.now() });
    logChange(tx, db, {
      hid: event.hid,
      actor: { uid: event.uid, email: clergyEmail },
      action: "unlink",
      changes: [{ personId: event.personId, field: "uid", from: "linked", to: "" }],
    });
  });
}

/**
 * Clergy pass a family's ownership to another linked member: for when the
 * owner moved away, reposed, or stopped responding.
 */
export async function transferOwnershipByClergy(
  db: Firestore,
  hid: string,
  personId: string,
  clergyEmail: string,
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const ref = db.collection(C.households).doc(String(hid));
    const household = (await tx.get(ref)).data() as StoredHousehold | undefined;
    const person = household?.people?.find((p) => p.id === personId);
    if (!household || !person?.uid || !isLiving(person)) {
      throw new MemberError("Ownership can only go to a living member who has signed in.", 400);
    }
    const from = household.ownerUid ?? "";
    if (from === person.uid) return;
    tx.update(ref, { ownerUid: person.uid, ...stamp(clergyEmail) });
    const by: Actor = { uid: person.uid, email: clergyEmail };
    logChange(tx, db, { hid, actor: by, action: "owner", changes: [{ personId, field: "ownerUid", from, to: person.uid }] });
    // Not undoable through undoLink (no link changed); clergy can transfer again.
    tx.create(db.collection(C.events).doc(), {
      type: "owner-by-clergy",
      uid: person.uid,
      email: normalizeEmail(person.email),
      hid,
      personId: null,
      name: displayName(person),
      by: clergyEmail,
      at: Timestamp.now(),
      undone: false,
    });
  });
}

/** Recent link, join and ownership notices, newest first, for clergy. */
export async function recentEvents(db: Firestore, limit = 50) {
  const snap = await db.collection(C.events).orderBy("at", "desc").limit(limit).get();
  return snap.docs.map((d) => {
    const e = d.data();
    return {
      id: d.id,
      type: e.type as string,
      email: e.email as string,
      hid: e.hid as string,
      personId: (e.personId as string | null) ?? null,
      name: e.name as string,
      by: e.by as string,
      at: (e.at as Timestamp).toDate().toISOString(),
      undone: !!e.undone,
    };
  });
}

// ---------------------------------------------------------------------------
// The family page
// ---------------------------------------------------------------------------

export async function getFamily(db: Firestore, uid: string): Promise<MemberFamily | null> {
  const link = await findLink(db, uid);
  return link ? memberView(link.household, uid) : null;
}

async function requireLinkTx(db: Firestore, tx: Transaction, uid: string) {
  const link = (await tx.get(db.collection(C.links).doc(uid))).data() as { hid: string } | undefined;
  if (!link) throw new MemberError("Your account isn't linked to a family yet.", 403);
  const ref = db.collection(C.households).doc(link.hid);
  const household = (await tx.get(ref)).data() as StoredHousehold | undefined;
  const me = household && personForUid(household, uid);
  if (!household || !me) throw new MemberError("Your account isn't linked to a family yet.", 403);
  return { hid: link.hid, ref, household, me };
}

async function requireOwnerTx(db: Firestore, tx: Transaction, uid: string) {
  const link = await requireLinkTx(db, tx, uid);
  if (!isOwner(link.household, uid)) throw new MemberError(NOT_OWNER, 403);
  return link;
}

/** A member's edit, within what they may change. Logged in memberChanges and on the household. */
export async function updateFamily(db: Firestore, actor: Actor, edit: unknown): Promise<MemberFamily> {
  await findLink(db, actor.uid); // refreshes the cached link if clergy changed it
  return db.runTransaction(async (tx) => {
    const { hid, ref, household } = await requireLinkTx(db, tx, actor.uid);
    const result = applyFamilyEdit(household, actor.uid, edit);
    if (result.changes.length === 0) return memberView(household, actor.uid);
    tx.update(ref, { ...result.address, people: result.people, familyName: familyNameOf(result.people), ...stamp(actor.email) });
    logChange(tx, db, { hid, actor, action: "edit", changes: result.changes });
    return memberView({ ...household, ...result.address, people: result.people }, actor.uid);
  });
}

// ---------------------------------------------------------------------------
// Onboarding: a family the directory doesn't have yet
// ---------------------------------------------------------------------------

export type OnboardingState = {
  pendingIntake: boolean;
  pendingRequest: boolean;
  pendingTransfer: boolean;
  pendingNameMatch: boolean;
};

export async function onboardingState(db: Firestore, uid: string): Promise<OnboardingState> {
  const [intake, request, transfer, nameMatch] = await Promise.all([
    db.collection(C.intake).where("uid", "==", uid).get(),
    db.collection(C.joinRequests).doc(uid).get(),
    db.collection(C.transfers).doc(uid).get(),
    db.collection(C.nameMatches).doc(uid).get(),
  ]);
  // Whatever happened to a request (no such family, waiting, declined), the
  // requester sees the same "request sent", so it never tells them whether a
  // family exists or what the owner decided. Approval links them instead.
  return {
    pendingIntake: intake.docs.some((d) => d.get("status") === "pending"),
    pendingRequest: request.exists && request.get("status") !== "approved",
    pendingTransfer: transfer.exists && transfer.get("status") !== "approved",
    // Written for every name checked, matched or not, so this says nothing either.
    pendingNameMatch: nameMatch.exists && nameMatch.get("status") !== "approved",
  };
}

/**
 * Saves the onboarding form as a directoryIntake entry for clergy to review.
 * Sending it again while one is pending updates that entry instead of adding
 * another. The name the member gave for themselves is then checked against
 * the directory (see suggestByName), for members who signed in by email link
 * and so came without a name.
 */
export async function submitOnboarding(db: Firestore, actor: Actor, form: unknown): Promise<string> {
  if (await findLink(db, actor.uid)) throw new MemberError("You're already linked to a family.", 409);
  const { household, people } = cleanOnboarding(form, actor.email);
  const existing = (await db.collection(C.intake).where("uid", "==", actor.uid).get()).docs.find(
    (d) => d.get("status") === "pending",
  );
  // Shaped to pass isValidIntake in firestore.rules, so clergy can edit it in the CMS.
  const entry = {
    household,
    people,
    status: "pending",
    source: "Website",
    receivedAt: new Date().toISOString(),
    uid: actor.uid,
  };
  const id = existing ? existing.id : (await db.collection(C.intake).add(entry)).id;
  if (existing) await existing.ref.set(entry);
  await suggestByName(db, actor, { first: people[0].first, last: people[0].last }, "onboarding");
  return id;
}

// ---------------------------------------------------------------------------
// Invites: the owner shares a link
// ---------------------------------------------------------------------------

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createInvite(db: Firestore, actor: Actor): Promise<{ token: string; expiresAt: string }> {
  await findLink(db, actor.uid);
  const token = randomBytes(24).toString("base64url");
  const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_HOURS * 3600_000);
  await db.runTransaction(async (tx) => {
    const { hid } = await requireOwnerTx(db, tx, actor.uid);
    // Only the hash is stored, so the database never holds a usable link.
    tx.create(db.collection(C.invites).doc(hashToken(token)), {
      hid,
      createdBy: actor.uid,
      createdByEmail: actor.email,
      createdAt: Timestamp.now(),
      expiresAt,
      usedAt: null,
      usedBy: null,
    });
  });
  return { token, expiresAt: expiresAt.toDate().toISOString() };
}

type InviteDoc = { hid: string; expiresAt: Timestamp; usedAt: Timestamp | null };

function inviteUsable(invite: InviteDoc | undefined): invite is InviteDoc {
  return !!invite && !invite.usedAt && invite.expiresAt.toMillis() > Date.now();
}

/** What an invitee sees: the family's last name and who they might be. Null if the link is no good. */
export async function previewInvite(db: Firestore, token: string) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const invite = (await db.collection(C.invites).doc(hashToken(token)).get()).data() as InviteDoc | undefined;
  if (!inviteUsable(invite)) return null;
  const household = (await db.collection(C.households).doc(invite.hid).get()).data() as StoredHousehold | undefined;
  if (!household || household.archived) return null;
  const head = household.people?.find((p) => p.relation === "head") ?? household.people?.[0];
  return { familyName: head?.last ?? "", people: claimablePeople(household) };
}

export type InviteOutcome = "joined" | "requested";

/**
 * The invitee joins, with no clergy step (clergy get a notice they can undo):
 * as a listed adult nobody has linked, or as a new person, either way as a
 * regular member. Saying they are the head or spouse instead sends a transfer
 * request to the owner.
 */
export async function acceptInvite(
  db: Firestore,
  actor: Actor,
  token: string,
  choice: { personId?: unknown; add?: unknown },
): Promise<InviteOutcome> {
  if (await findLink(db, actor.uid)) throw new MemberError("You're already linked to a family.", 409);
  return db.runTransaction(async (tx) => {
    const inviteRef = db.collection(C.invites).doc(hashToken(String(token)));
    const invite = (await tx.get(inviteRef)).data() as InviteDoc | undefined;
    if (!inviteUsable(invite)) throw new MemberError("This invite link has expired or was already used.", 410);
    const linkRef = db.collection(C.links).doc(actor.uid);
    if ((await tx.get(linkRef)).exists) throw new MemberError("You're already linked to a family.", 409);
    const ref = db.collection(C.households).doc(invite.hid);
    const household = (await tx.get(ref)).data() as StoredHousehold | undefined;
    if (!household || household.archived) throw new MemberError("This invite link has expired or was already used.", 410);
    const used = { usedAt: Timestamp.now(), usedBy: actor.uid };

    const target = typeof choice.personId === "string" ? household.people?.find((p) => p.id === choice.personId) : undefined;
    if (target && isOwnerRelation(target) && ownerUid(household)) {
      if (target.uid || !isLiving(target) || !isAdult(target)) {
        throw new MemberError("That person can't be linked. Choose another, or add yourself.");
      }
      tx.set(db.collection(C.transfers).doc(actor.uid), {
        uid: actor.uid,
        email: actor.email,
        hid: invite.hid,
        personId: target.id,
        status: "pending",
        createdAt: Timestamp.now(),
      });
      tx.update(inviteRef, used);
      return "requested";
    }

    // With no owner (say, clergy unlinked them), the head or spouse can be claimed directly.
    const { people, person, change } = joinPeople(household, actor, choice, !ownerUid(household));
    tx.update(ref, { people, familyName: familyNameOf(people), ...ownerIfNone(household, actor.uid), ...stamp(actor.email) });
    tx.set(linkRef, { hid: invite.hid, personId: person.id, at: Timestamp.now() });
    tx.update(inviteRef, used);
    logEvent(tx, db, { type: "joined-invite", actor, hid: invite.hid, person });
    logChange(tx, db, { hid: invite.hid, actor, action: "join", changes: [change] });
    return "joined";
  });
}

/** Link the actor to a listed adult, or add them; shared by invites and approved requests. */
function joinPeople(
  household: StoredHousehold,
  actor: Actor,
  choice: { personId?: unknown; add?: unknown; addPerson?: StoredPerson },
  allowOwnerPlaces = false,
): { people: StoredPerson[]; person: StoredPerson; change: Change } {
  const list = household.people ?? [];
  if (typeof choice.personId === "string") {
    const found = list.find((p) => p.id === choice.personId);
    if (!found || found.uid || !isLiving(found) || !isAdult(found) || (isOwnerRelation(found) && !allowOwnerPlaces)) {
      throw new MemberError("That person can't be linked. Choose another, or add yourself.");
    }
    const person = { ...found, uid: actor.uid, ...(found.email ? {} : { email: actor.email }) };
    return {
      people: list.map((p) => (p.id === found.id ? person : p)),
      person,
      change: { personId: found.id, field: "uid", from: "", to: "joined" },
    };
  }
  const added = choice.addPerson ?? cleanNewAdult(choice.add, actor.email);
  const person = { ...added, uid: actor.uid };
  if (list.length >= 60) throw new MemberError("This family's list is full. Contact the church.");
  return {
    people: [...list, person],
    person,
    change: { personId: person.id, field: "added", from: "", to: displayName(person) },
  };
}

// ---------------------------------------------------------------------------
// Requests the owner decides: join requests and transfer requests
// ---------------------------------------------------------------------------

/**
 * Stores a request to join the family with an adult who has this email. The
 * family's owner sees it. Whether or not such a family exists, the caller gets
 * the same answer, so nobody can use this to find out who is in the directory.
 */
export async function requestJoin(db: Firestore, actor: Actor, form: unknown): Promise<void> {
  const input = cleanJoinRequest(form);
  if (await findLink(db, actor.uid)) return;
  const hid = findParentHousehold(await allHouseholds(db), input.parentEmail);
  await db.collection(C.joinRequests).doc(actor.uid).set({
    uid: actor.uid,
    email: actor.email,
    first: input.first,
    last: input.last,
    dob: input.dob,
    phone: input.phone,
    parentEmail: input.parentEmail,
    hid,
    status: hid ? "pending" : "unmatched",
    createdAt: Timestamp.now(),
  });
}

export type NameMatchRequest = {
  id: string;
  /** The name the requester gave (Google's, or typed during onboarding). */
  name: string;
  email: string;
  personId: string;
  personName: string;
  /** The person is the head or spouse: approving makes the requester the owner. */
  transfer: boolean;
};

export type OwnerRequests = {
  join: { id: string; first: string; last: string; email: string }[];
  transfer: { id: string; email: string; personId: string; personName: string }[];
  nameMatch: NameMatchRequest[];
};

/** Requests waiting for the signed-in owner. Empty for everyone else. */
export async function listRequests(db: Firestore, actor: Actor): Promise<OwnerRequests> {
  const link = await findLink(db, actor.uid);
  if (!link || !isOwner(link.household, actor.uid)) return { join: [], transfer: [], nameMatch: [] };
  const [join, transfer, nameMatch] = await Promise.all([
    db.collection(C.joinRequests).where("hid", "==", link.hid).get(),
    db.collection(C.transfers).where("hid", "==", link.hid).get(),
    db.collection(C.nameMatches).where("hid", "==", link.hid).get(),
  ]);
  const name = (personId: string) => displayName(link.household.people?.find((p) => p.id === personId));
  return {
    join: join.docs
      .filter((d) => d.get("status") === "pending")
      .map((d) => ({
        id: d.id,
        first: String(d.get("first") ?? ""),
        last: String(d.get("last") ?? ""),
        email: String(d.get("email") ?? ""),
      })),
    transfer: transfer.docs
      .filter((d) => d.get("status") === "pending")
      .map((d) => ({
        id: d.id,
        email: String(d.get("email") ?? ""),
        personId: String(d.get("personId") ?? ""),
        personName: name(String(d.get("personId") ?? "")),
      })),
    nameMatch: await openNameMatches(db, nameMatch.docs, link.household),
  };
}

type JoinDecision = { approve?: unknown; personId?: unknown; relation?: unknown };

/** Fills in a requester's cached link, so approving can't link one account to two people. */
async function refreshRequesterOf(db: Firestore, collection: string, requestId: string) {
  const uid = (await db.collection(collection).doc(String(requestId)).get()).get("uid");
  if (typeof uid === "string") await findLink(db, uid);
}

/**
 * Decides a join request inside a transaction, for the owner or (in a family
 * with no owner) clergy. Approved, the requester is linked to a listed adult
 * other than the head or spouse, or added with the relation chosen; with no
 * owner they become the owner, as the first member to link always does.
 */
async function settleJoinTx(
  tx: Transaction,
  db: Firestore,
  s: {
    requestRef: DocumentReference;
    request: DocumentData;
    hid: string;
    ref: DocumentReference;
    household: StoredHousehold;
    decision: JoinDecision;
    decider: Actor;
  },
): Promise<"approved" | "declined" | "stale"> {
  const { request, hid, household, decision } = s;
  const requester: Actor = { uid: request.uid, email: request.email };
  const linkRef = db.collection(C.links).doc(requester.uid);
  const alreadyLinked = (await tx.get(linkRef)).exists;
  const decided = { decidedAt: Timestamp.now(), decidedBy: s.decider.email };
  if (decision.approve !== true) {
    tx.update(s.requestRef, { status: "declined", ...decided });
    return "declined";
  }
  if (alreadyLinked) {
    tx.update(s.requestRef, { status: "stale", ...decided });
    return "stale";
  }
  const addPerson =
    typeof decision.personId === "string"
      ? undefined
      : cleanNewAdult(
          { first: request.first, last: request.last, dob: request.dob, phone: request.phone, relation: cleanRelationForJoin(decision.relation) },
          requester.email,
        );
  const { people, person, change } = joinPeople(household, requester, { personId: decision.personId, addPerson });
  tx.update(s.ref, { people, familyName: familyNameOf(people), ...ownerIfNone(household, requester.uid), ...stamp(s.decider.email) });
  tx.set(linkRef, { hid, personId: person.id, at: Timestamp.now() });
  tx.update(s.requestRef, { status: "approved", personId: person.id, ...decided });
  logEvent(tx, db, { type: "joined-request", actor: requester, hid, person, by: s.decider.email });
  logChange(tx, db, { hid, actor: s.decider, action: "approve-join", changes: [change] });
  return "approved";
}

/**
 * The owner approves a join request (linking the requester to a listed adult
 * other than the head or spouse, or adding them with the relation the owner
 * chooses) or declines it.
 */
export async function decideJoinRequest(
  db: Firestore,
  actor: Actor,
  requestId: string,
  decision: JoinDecision,
): Promise<void> {
  await findLink(db, actor.uid);
  // Fills in the requester's cached link if clergy linked them in the CMS,
  // so the check below can't link one account to two people.
  await refreshRequesterOf(db, C.joinRequests, requestId);
  const outcome = await db.runTransaction(async (tx) => {
    const { hid, ref, household } = await requireOwnerTx(db, tx, actor.uid);
    const requestRef = db.collection(C.joinRequests).doc(String(requestId));
    const request = (await tx.get(requestRef)).data();
    if (!request || request.hid !== hid || request.status !== "pending") {
      throw new MemberError("That request isn't waiting any more.", 404);
    }
    return settleJoinTx(tx, db, { requestRef, request, hid, ref, household, decision, decider: actor });
  });
  if (outcome === "stale") throw new MemberError("They've already joined a family.", 409);
}

/**
 * Decides a transfer request inside a transaction. Approved: the requester is
 * linked to the head or spouse they claimed and becomes the owner; any old
 * owner stays linked as a regular member. Declined: nothing changes.
 */
async function settleTransferTx(
  tx: Transaction,
  db: Firestore,
  s: {
    requestRef: DocumentReference;
    request: DocumentData;
    hid: string;
    ref: DocumentReference;
    household: StoredHousehold;
    approve: boolean;
    decider: Actor;
  },
): Promise<"approved" | "declined" | "stale"> {
  const { request } = s;
  const requester: Actor = { uid: request.uid, email: request.email };
  const alreadyLinked = (await tx.get(db.collection(C.links).doc(requester.uid))).exists;
  const decided = { decidedAt: Timestamp.now(), decidedBy: s.decider.email };
  if (!s.approve) {
    tx.update(s.requestRef, { status: "declined", ...decided });
    return "declined";
  }
  if (alreadyLinked) {
    tx.update(s.requestRef, { status: "stale", ...decided });
    return "stale";
  }
  approveTransferTx(tx, db, {
    hid: s.hid,
    ref: s.ref,
    household: s.household,
    owner: s.decider,
    requester,
    personId: request.personId,
    action: "approve-transfer",
  });
  tx.update(s.requestRef, { status: "approved", ...decided });
  return "approved";
}

/** The owner decides a transfer request (see settleTransferTx). */
export async function decideTransfer(
  db: Firestore,
  actor: Actor,
  requestId: string,
  approve: boolean,
): Promise<void> {
  await findLink(db, actor.uid);
  await refreshRequesterOf(db, C.transfers, requestId);
  const outcome = await db.runTransaction(async (tx) => {
    const { hid, ref, household } = await requireOwnerTx(db, tx, actor.uid);
    const requestRef = db.collection(C.transfers).doc(String(requestId));
    const request = (await tx.get(requestRef)).data();
    if (!request || request.hid !== hid || request.status !== "pending") {
      throw new MemberError("That request isn't waiting any more.", 404);
    }
    return settleTransferTx(tx, db, { requestRef, request, hid, ref, household, approve, decider: actor });
  });
  if (outcome === "stale") throw new MemberError("They've already joined a family.", 409);
}

/**
 * Someone is approved as the head or spouse: they're linked to that person
 * and become the owner; the old owner, if any, stays linked as a regular
 * member. Shared by transfer requests and name matches. `owner` is whoever
 * decided: the owner, or clergy for a family with no owner.
 */
function approveTransferTx(
  tx: Transaction,
  db: Firestore,
  t: {
    hid: string;
    ref: DocumentReference;
    household: StoredHousehold;
    owner: Actor;
    requester: Actor;
    personId: string;
    action: string;
  },
) {
  const { people, person, change } = joinPeople(t.household, t.requester, { personId: t.personId }, true);
  tx.update(t.ref, { people, familyName: familyNameOf(people), ownerUid: t.requester.uid, ...stamp(t.owner.email) });
  tx.set(db.collection(C.links).doc(t.requester.uid), { hid: t.hid, personId: person.id, at: Timestamp.now() });
  logEvent(tx, db, { type: "owner-transfer", actor: t.requester, hid: t.hid, person, by: t.owner.email });
  logChange(tx, db, {
    hid: t.hid,
    actor: t.owner,
    action: t.action,
    changes: [change, { field: "ownerUid", from: ownerUid(t.household) ?? "", to: t.requester.uid }],
  });
}

// ---------------------------------------------------------------------------
// Name matches: "someone in the directory has my name"
// ---------------------------------------------------------------------------
//
// A member with no email match may still be in the directory under their
// name. If exactly one living adult nobody has linked has that name, the
// family's owner is asked "is this them?" (or clergy, when the family has no
// owner). The requester never learns whether anyone matched: a request doc is
// written for every name checked, with status "unmatched" when nobody did, and
// every status but "approved" looks the same to them (onboardingState).
//
// memberNameMatches/{uid}, so an account has at most one request open at a
// time, and asking again while it's open changes nothing.

type NameMatchDoc = {
  uid: string;
  email: string;
  name: string;
  source: "google" | "onboarding";
  hid: string | null;
  personId: string | null;
  status: "pending" | "unmatched" | "approved" | "declined" | "stale";
  /** "hid/personId" of people this account was declined for, never suggested again. */
  declined?: string[];
};

const MATCH_GONE = "That request no longer applies. The person may have signed in another way.";

/**
 * Checks a name against the directory and, on exactly one match, asks that
 * family to confirm. Writes the same kind of doc whether or not anyone
 * matched, and leaves an open request alone (one at a time per account).
 */
export async function suggestByName(
  db: Firestore,
  actor: Actor,
  name: GivenName | string,
  source: NameMatchDoc["source"],
  households?: { id: string; data: StoredHousehold }[],
): Promise<void> {
  const given = typeof name === "string" ? name.trim() : `${name.first.trim()} ${name.last.trim()}`.trim();
  if (!given) return;
  const ref = db.collection(C.nameMatches).doc(actor.uid);
  const existing = (await ref.get()).data() as NameMatchDoc | undefined;
  if (existing?.status === "pending") return;
  if (!households && (await findLink(db, actor.uid))) return;
  const matches = findNameMatches(households ?? (await allHouseholds(db)), name);
  const declined = existing?.declined ?? [];
  const match =
    matches.length === 1 && !declined.includes(`${matches[0].hid}/${matches[0].personId}`) ? matches[0] : null;
  const doc: NameMatchDoc & { createdAt: Timestamp } = {
    uid: actor.uid,
    email: actor.email,
    name: given.slice(0, 200),
    source,
    hid: match?.hid ?? null,
    personId: match?.personId ?? null,
    status: match ? "pending" : "unmatched",
    declined,
    createdAt: Timestamp.now(),
  };
  await ref.set(doc);
}

/** The person a request is for, if it can still be approved: there, unlinked, a living adult. */
function nameMatchPerson(household: StoredHousehold | undefined, personId: unknown): StoredPerson | null {
  if (!household || household.archived || typeof personId !== "string") return null;
  const person = household.people?.find((p) => p.id === personId);
  if (!person || person.uid || person.status === "moved" || !isLiving(person) || !isAdult(person)) return null;
  return person;
}

async function openNameMatches(
  db: Firestore,
  docs: QueryDocumentSnapshot[],
  household: StoredHousehold,
): Promise<NameMatchRequest[]> {
  const open: NameMatchRequest[] = [];
  for (const d of docs) {
    const r = d.data() as NameMatchDoc;
    if (r.status !== "pending") continue;
    const person = nameMatchPerson(household, r.personId);
    // Linked some other way meanwhile: left out here, and settled as stale if anyone decides it.
    if (!person || (await db.collection(C.links).doc(r.uid).get()).exists) continue;
    open.push({
      id: d.id,
      name: r.name,
      email: r.email,
      personId: person.id,
      personName: displayName(person),
      transfer: isOwnerRelation(person),
    });
  }
  return open;
}

/**
 * Decides a name match inside a transaction. With the owner deciding, the
 * head or spouse goes through the transfer rule (the requester becomes the
 * owner); anyone else is linked as a regular member. With clergy deciding
 * (the family has no owner), the requester is linked and becomes the owner,
 * as the first member to link always does.
 */
async function settleNameMatchTx(
  tx: Transaction,
  db: Firestore,
  s: {
    requestRef: DocumentReference;
    request: NameMatchDoc;
    hid: string;
    ref: DocumentReference;
    household: StoredHousehold;
    approve: boolean;
    decider: Actor;
    byOwner: boolean;
  },
): Promise<"approved" | "declined" | "stale"> {
  const { request, hid, household } = s;
  const linkRef = db.collection(C.links).doc(request.uid);
  const alreadyLinked = (await tx.get(linkRef)).exists;
  // A family form the requester sent meanwhile, so clergy don't approve it
  // too and link the same account to a second family.
  const intakes = s.approve ? (await tx.get(db.collection(C.intake).where("uid", "==", request.uid))).docs : [];
  const decided = { decidedAt: Timestamp.now(), decidedBy: s.decider.email };
  if (!s.approve) {
    tx.update(s.requestRef, {
      status: "declined",
      declined: FieldValue.arrayUnion(`${hid}/${request.personId}`),
      ...decided,
    });
    return "declined";
  }
  const person = nameMatchPerson(household, request.personId);
  if (alreadyLinked || !person) {
    tx.update(s.requestRef, { status: "stale", ...decided });
    return "stale";
  }
  const requester: Actor = { uid: request.uid, email: request.email };
  if (s.byOwner && isOwnerRelation(person)) {
    approveTransferTx(tx, db, {
      hid,
      ref: s.ref,
      household,
      owner: s.decider,
      requester,
      personId: person.id,
      action: "approve-name-match",
    });
  } else {
    const { people, person: linked, change } = joinPeople(household, requester, { personId: person.id }, !s.byOwner);
    tx.update(s.ref, { people, familyName: familyNameOf(people), ...ownerIfNone(household, requester.uid), ...stamp(s.decider.email) });
    tx.set(linkRef, { hid, personId: linked.id, at: Timestamp.now() });
    logEvent(tx, db, { type: "joined-name-match", actor: requester, hid, person: linked, by: s.decider.email });
    logChange(tx, db, { hid, actor: s.decider, action: "approve-name-match", changes: [change] });
  }
  for (const intake of intakes) {
    if (intake.get("status") !== "pending") continue;
    tx.update(intake.ref, {
      status: "merged",
      hid,
      resolvedAt: new Date().toISOString(),
      note: `Linked on the website to ${displayName(person)}, confirmed by name by ${s.decider.email}. Add anyone else on this form by hand.`,
    });
  }
  tx.update(s.requestRef, { status: "approved", ...decided });
  return "approved";
}

/**
 * Fills in the requester's cached link if clergy linked them in the CMS, so
 * approving can't link one account to two people.
 */
const refreshRequester = (db: Firestore, requestId: string) => refreshRequesterOf(db, C.nameMatches, requestId);

/** The family's owner answers "is this them?". */
export async function decideNameMatch(db: Firestore, actor: Actor, requestId: string, approve: boolean): Promise<void> {
  await findLink(db, actor.uid);
  await refreshRequester(db, requestId);
  const outcome = await db.runTransaction(async (tx) => {
    const { hid, ref, household } = await requireOwnerTx(db, tx, actor.uid);
    const requestRef = db.collection(C.nameMatches).doc(String(requestId));
    const request = (await tx.get(requestRef)).data() as NameMatchDoc | undefined;
    if (!request || request.hid !== hid || request.status !== "pending") {
      throw new MemberError("That request isn't waiting any more.", 404);
    }
    return settleNameMatchTx(tx, db, { requestRef, request, hid, ref, household, approve, decider: actor, byOwner: true });
  });
  if (outcome === "stale") throw new MemberError(MATCH_GONE, 409);
}

/** Open name matches for families with no owner, which clergy decide instead. */
export async function nameMatchesForClergy(db: Firestore) {
  const pending = await db.collection(C.nameMatches).where("status", "==", "pending").get();
  const family = ownerlessFamilies(db);
  const out: (NameMatchRequest & { hid: string; familyName: string; createdAt: string | null })[] = [];
  for (const d of pending.docs) {
    const found = await family(d.get("hid"));
    if (!found) continue;
    const [open] = await openNameMatches(db, [d], found.household);
    if (!open) continue;
    out.push({ ...open, hid: found.hid, familyName: found.familyName, createdAt: isoTime(d.get("createdAt")) });
  }
  return out;
}

/** Clergy answer "is this them?" for a family with no owner. A family with an owner decides for itself. */
export async function decideNameMatchByClergy(
  db: Firestore,
  requestId: string,
  approve: boolean,
  clergyEmail: string,
): Promise<void> {
  await refreshRequester(db, requestId);
  const outcome = await db.runTransaction(async (tx) => {
    const requestRef = db.collection(C.nameMatches).doc(String(requestId));
    const request = (await tx.get(requestRef)).data() as NameMatchDoc | undefined;
    if (!request || request.status !== "pending" || !request.hid) {
      throw new MemberError("That request isn't waiting any more.", 404);
    }
    const ref = db.collection(C.households).doc(request.hid);
    const household = ((await tx.get(ref)).data() ?? {}) as StoredHousehold;
    if (ownerUid(household)) throw new MemberError("This family has an account holder, who decides.", 409);
    // As in undoLink, the log names the requester's account and the clergy email.
    const decider: Actor = { uid: request.uid, email: clergyEmail };
    return settleNameMatchTx(tx, db, {
      requestRef,
      request,
      hid: request.hid,
      ref,
      household,
      approve,
      decider,
      byOwner: false,
    });
  });
  if (outcome === "stale") throw new MemberError(MATCH_GONE, 409);
}

// ---------------------------------------------------------------------------
// Clergy decide for families with no owner
// ---------------------------------------------------------------------------
//
// Join and transfer requests go to the family's owner. A family nobody has
// signed in to yet has no owner, and undoing the owner's link (or the owner
// reposing) leaves one without; clergy decide those requests instead, through
// /api/member/clergy, with the same rules the owner follows. Once the family
// has an owner again, the owner decides.

function isoTime(value: unknown): string | null {
  return value instanceof Timestamp ? value.toDate().toISOString() : null;
}

/** Looks up households by id, once each, and returns only those with no current owner. */
function ownerlessFamilies(db: Firestore) {
  const cache = new Map<string, StoredHousehold | undefined>();
  return async (hid: unknown) => {
    if (typeof hid !== "string" || !hid) return null;
    if (!cache.has(hid)) cache.set(hid, (await db.collection(C.households).doc(hid).get()).data() as StoredHousehold | undefined);
    const household = cache.get(hid);
    if (!household || ownerUid(household)) return null;
    return { hid, household, familyName: familyNameOf(household.people), archived: !!household.archived };
  };
}

export type ClergyJoinRequest = {
  id: string;
  first: string;
  last: string;
  email: string;
  parentEmail: string;
  hid: string;
  familyName: string;
  archived: boolean;
  createdAt: string | null;
  /** Listed adults nobody has linked, other than the head or spouse, whom approving may link them to. */
  people: { id: string; name: string }[];
};

/** Pending join requests for families with no owner. */
export async function joinRequestsForClergy(db: Firestore): Promise<ClergyJoinRequest[]> {
  const pending = await db.collection(C.joinRequests).where("status", "==", "pending").get();
  const family = ownerlessFamilies(db);
  const out: ClergyJoinRequest[] = [];
  for (const d of pending.docs) {
    const found = await family(d.get("hid"));
    if (!found) continue;
    out.push({
      id: d.id,
      first: String(d.get("first") ?? ""),
      last: String(d.get("last") ?? ""),
      email: String(d.get("email") ?? ""),
      parentEmail: String(d.get("parentEmail") ?? ""),
      hid: found.hid,
      familyName: found.familyName,
      archived: found.archived,
      createdAt: isoTime(d.get("createdAt")),
      people: claimablePeople(found.household)
        .filter((p) => !p.needsApproval)
        .map((p) => ({ id: p.id, name: [p.first, p.last].filter(Boolean).join(" ") })),
    });
  }
  return out;
}

export type ClergyTransferRequest = {
  id: string;
  email: string;
  hid: string;
  familyName: string;
  archived: boolean;
  personId: string;
  personName: string;
  createdAt: string | null;
};

/** Pending transfer requests (an invitee who says they're the head or spouse) for families with no owner. */
export async function transferRequestsForClergy(db: Firestore): Promise<ClergyTransferRequest[]> {
  const pending = await db.collection(C.transfers).where("status", "==", "pending").get();
  const family = ownerlessFamilies(db);
  const out: ClergyTransferRequest[] = [];
  for (const d of pending.docs) {
    const found = await family(d.get("hid"));
    if (!found) continue;
    const personId = String(d.get("personId") ?? "");
    out.push({
      id: d.id,
      email: String(d.get("email") ?? ""),
      hid: found.hid,
      familyName: found.familyName,
      archived: found.archived,
      personId,
      personName: displayName(found.household.people?.find((p) => p.id === personId)),
      createdAt: isoTime(d.get("createdAt")),
    });
  }
  return out;
}

/** A request and its family, for clergy: still pending, and the family still has no owner. */
async function ownerlessRequestTx(
  tx: Transaction,
  db: Firestore,
  s: { collection: string; requestId: string; approve: boolean; clergyEmail: string },
) {
  const requestRef = db.collection(s.collection).doc(String(s.requestId));
  const request = (await tx.get(requestRef)).data();
  if (!request || request.status !== "pending" || typeof request.hid !== "string" || !request.hid) {
    throw new MemberError("That request isn't waiting any more.", 404);
  }
  const ref = db.collection(C.households).doc(request.hid);
  const household = (await tx.get(ref)).data() as StoredHousehold | undefined;
  if (!household) throw new MemberError("That family is no longer in the directory.", 404);
  if (ownerUid(household)) throw new MemberError("This family has an account holder, who decides.", 409);
  if (s.approve && household.archived) {
    throw new MemberError("That family is archived. Decline the request, or restore the family first.", 409);
  }
  // As in undoLink, the log names the requester's account and the clergy email.
  const decider: Actor = { uid: String(request.uid), email: s.clergyEmail };
  return { requestRef, request, hid: request.hid as string, ref, household, decider };
}

/** Clergy decide a join request for a family with no owner. Approved, the requester links and becomes the owner. */
export async function decideJoinRequestByClergy(
  db: Firestore,
  requestId: string,
  decision: JoinDecision,
  clergyEmail: string,
): Promise<void> {
  await refreshRequesterOf(db, C.joinRequests, requestId);
  const approve = decision.approve === true;
  const outcome = await db.runTransaction(async (tx) => {
    const r = await ownerlessRequestTx(tx, db, { collection: C.joinRequests, requestId, approve, clergyEmail });
    return settleJoinTx(tx, db, { ...r, decision });
  });
  if (outcome === "stale") throw new MemberError("They've already joined a family.", 409);
}

/**
 * Clergy decide a transfer request for a family with no owner. Approved, the
 * requester links to the head or spouse they claimed and becomes the owner.
 */
export async function decideTransferByClergy(
  db: Firestore,
  requestId: string,
  approve: boolean,
  clergyEmail: string,
): Promise<void> {
  await refreshRequesterOf(db, C.transfers, requestId);
  const outcome = await db.runTransaction(async (tx) => {
    const r = await ownerlessRequestTx(tx, db, { collection: C.transfers, requestId, approve, clergyEmail });
    return settleTransferTx(tx, db, { ...r, approve });
  });
  if (outcome === "stale") throw new MemberError("They've already joined a family.", 409);
}
