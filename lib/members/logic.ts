// Pure rules for members of the parish directory: who matches a sign-in, who
// counts as an adult, what a member may see, and what they may change. No
// Firestore here, so all of it can be unit-tested (tests/members/).
//
// The stored shapes mirror cms/src/directory/types.ts, which is the data
// contract with the CMS. Only the fields this file needs are listed.

export type Relation =
  | "head" | "spouse" | "son" | "daughter" | "father" | "mother" | "brother" | "sister"
  | "grandfather" | "grandmother" | "grandson" | "granddaughter" | "other" | "ward";

export const RELATIONS: Relation[] = [
  "head", "spouse", "son", "daughter", "father", "mother", "brother", "sister",
  "grandfather", "grandmother", "grandson", "granddaughter", "other", "ward",
];

/** A person as stored inside a household's `people` list. Other fields are kept as they are. */
export type StoredPerson = {
  id: string;
  first?: string;
  last?: string;
  relation?: string;
  dob?: string;
  bmonth?: number | "";
  bday?: number | "";
  phone?: string;
  email?: string;
  status?: string;
  uid?: string;
  [field: string]: unknown;
};

export type StoredHousehold = {
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  archived?: boolean;
  people?: StoredPerson[];
  [field: string]: unknown;
};

/** What a member's browser receives about one person. Nothing pastoral. */
export type MemberPerson = {
  id: string;
  first: string;
  last: string;
  relation: string;
  dob: string;
  phone: string;
  email: string;
  adult: boolean;
  /** Someone has signed in as this person. Never the account itself. */
  linked: boolean;
  me: boolean;
};

export type MemberFamily = {
  street: string;
  city: string;
  state: string;
  zip: string;
  people: MemberPerson[];
  /** The signed-in member is the head or spouse, so may edit and invite. */
  canManage: boolean;
};

export class MemberError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Emails, ages, and who is who
// ---------------------------------------------------------------------------

/**
 * Emails are compared trimmed and lowercased. Google treats addresses as
 * case-insensitive, and the CMS stores admin emails in lowercase too.
 */
export function normalizeEmail(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

const MANAGERS = new Set(["head", "spouse"]);
// Without a birth date, these relations are taken to be adults.
const ADULT_RELATIONS = new Set(["head", "spouse", "father", "mother", "grandfather", "grandmother"]);

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isValidDay(day: unknown): day is string {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

export function ageOn(dob: string, on: string): number {
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = on.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

/**
 * Only adults (18+) get accounts. With a full birth date, that's the age.
 * Without one, heads, spouses, parents and grandparents count as adults and
 * everyone else doesn't: a son with no birth date on file can't link until a
 * parent adds it, or he can ask to join instead.
 */
export function isAdult(person: Pick<StoredPerson, "dob" | "relation">, on = today()): boolean {
  if (isValidDay(person.dob)) return ageOn(person.dob, on) >= 18;
  return ADULT_RELATIONS.has(person.relation ?? "");
}

export function isLiving(person: Pick<StoredPerson, "status">): boolean {
  return person.status !== "reposed";
}

/** Children stay on their parents' record; their names and birthdays are the parents' to edit. */
export function isChild(person: StoredPerson, on = today()): boolean {
  return !isAdult(person, on);
}

export function canManage(person: StoredPerson | undefined): boolean {
  return !!person && MANAGERS.has(person.relation ?? "");
}

// ---------------------------------------------------------------------------
// Matching a sign-in to the directory
// ---------------------------------------------------------------------------

export type Match = { hid: string; personId: string };

/**
 * Living adults whose email equals the signed-in email, in families that
 * aren't archived and who aren't linked to an account yet. Exactly one match
 * links straight away; none or several go to onboarding.
 */
export function findEmailMatches(
  households: { id: string; data: StoredHousehold }[],
  email: string,
  on = today(),
): Match[] {
  const wanted = normalizeEmail(email);
  if (!wanted) return [];
  const matches: Match[] = [];
  for (const { id, data } of households) {
    if (data.archived) continue;
    for (const person of data.people ?? []) {
      if (!person?.id || person.uid) continue;
      if (!isLiving(person) || !isAdult(person, on)) continue;
      if (normalizeEmail(person.email) === wanted) matches.push({ hid: id, personId: person.id });
    }
  }
  return matches;
}

/** The person in this household already linked to this account, if any. */
export function personForUid(household: StoredHousehold, uid: string): StoredPerson | undefined {
  if (household.archived) return undefined;
  return (household.people ?? []).find((p) => p?.uid === uid && isLiving(p));
}

/** Find the household of a parent (head or spouse) by email, for join requests. */
export function findParentHousehold(households: { id: string; data: StoredHousehold }[], email: string): string | null {
  const wanted = normalizeEmail(email);
  if (!wanted) return null;
  const found = new Set<string>();
  for (const { id, data } of households) {
    if (data.archived) continue;
    for (const p of data.people ?? []) {
      if (canManage(p) && isLiving(p) && normalizeEmail(p.email) === wanted) found.add(id);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

// ---------------------------------------------------------------------------
// What a member sees
// ---------------------------------------------------------------------------

const str = (v: unknown) => (typeof v === "string" ? v : "");

function birthday(p: StoredPerson): string {
  if (isValidDay(p.dob)) return p.dob;
  // Month and day without a year: shown as --MM-DD.
  if (typeof p.bmonth === "number" && typeof p.bday === "number") {
    return `--${String(p.bmonth).padStart(2, "0")}-${String(p.bday).padStart(2, "0")}`;
  }
  return "";
}

/**
 * The member-safe view of a household: address, and for each living person
 * their name, relation, birthday and contact details. Built from an allowlist,
 * so status, ranks, engagement, other people's accounts and anything added to
 * the directory later never reach the browser.
 */
export function memberView(household: StoredHousehold, uid: string, on = today()): MemberFamily {
  const me = personForUid(household, uid);
  return {
    street: str(household.street),
    city: str(household.city),
    state: str(household.state),
    zip: str(household.zip),
    canManage: canManage(me),
    people: (household.people ?? [])
      .filter((p) => p?.id && isLiving(p))
      .map((p) => ({
        id: p.id,
        first: str(p.first),
        last: str(p.last),
        relation: str(p.relation),
        dob: birthday(p),
        phone: str(p.phone),
        email: str(p.email),
        adult: isAdult(p, on),
        linked: !!p.uid,
        me: p.uid === uid,
      })),
  };
}

/** Names of the living adults nobody has linked yet: who an invitee may be. */
export function claimablePeople(household: StoredHousehold, on = today()) {
  return (household.people ?? [])
    .filter((p) => p?.id && !p.uid && isLiving(p) && isAdult(p, on))
    .map((p) => ({ id: p.id, first: str(p.first), last: str(p.last) }));
}

// ---------------------------------------------------------------------------
// Checking what members send
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value: unknown, max: number, label: string, required = false): string {
  if (value === undefined || value === null) {
    if (required) throw new MemberError(`${label} is required.`);
    return "";
  }
  if (typeof value !== "string") throw new MemberError(`${label} must be text.`);
  const v = value.trim();
  if (required && !v) throw new MemberError(`${label} is required.`);
  if (v.length > max) throw new MemberError(`${label} is too long.`);
  return v;
}

function email(value: unknown, label = "Email"): string {
  const v = normalizeEmail(text(value, 200, label));
  if (v && !EMAIL_RE.test(v)) throw new MemberError(`${label} doesn't look like an email address.`);
  return v;
}

function day(value: unknown, label: string, on: string, required = false): string {
  const v = text(value, 10, label, required);
  if (!v) return "";
  if (!isValidDay(v)) throw new MemberError(`${label} must be a date.`);
  if (v > on) throw new MemberError(`${label} can't be in the future.`);
  if (v < "1900-01-01") throw new MemberError(`${label} is too far in the past.`);
  return v;
}

function relation(value: unknown, allowed: readonly string[] = RELATIONS): Relation {
  if (typeof value !== "string" || !allowed.includes(value)) throw new MemberError("Choose a relation.");
  return value as Relation;
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export type Address = { street: string; city: string; state: string; zip: string };

export function cleanAddress(value: unknown): Address {
  const a = obj(value);
  return {
    street: text(a.street, 300, "Street"),
    city: text(a.city, 100, "City"),
    state: text(a.state, 50, "State"),
    zip: text(a.zip, 20, "ZIP code"),
  };
}

export function newPersonId(): string {
  return `w${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 15)}`;
}

/** Keep only the fields that are set, so stored people stay tidy. */
function compact<T extends Record<string, unknown>>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== undefined)) as T;
}

// --- Onboarding --------------------------------------------------------------

export type IntakePerson = {
  id: string;
  first: string;
  last: string;
  relation: Relation;
  dob?: string;
  phone?: string;
  email?: string;
};

/**
 * A new family from the onboarding form. The first person is the member who
 * is signed in, and their email is always the one they signed in with.
 */
export function cleanOnboarding(value: unknown, signedInEmail: string, on = today()) {
  const v = obj(value);
  const list = Array.isArray(v.people) ? v.people : [];
  if (list.length === 0) throw new MemberError("Add at least yourself.");
  if (list.length > 20) throw new MemberError("That's more people than one family form takes. Contact the church.");
  const people: IntakePerson[] = list.map((raw, i) => {
    const p = obj(raw);
    const who = i === 0 ? "Your" : `Person ${i + 1}'s`;
    return compact({
      id: newPersonId(),
      first: text(p.first, 100, `${who} first name`, true),
      last: text(p.last, 100, `${who} last name`, true),
      relation: relation(p.relation),
      dob: day(p.dob, `${who} birthday`, on),
      phone: text(p.phone, 50, `${who} phone`),
      email: i === 0 ? normalizeEmail(signedInEmail) : email(p.email, `${who} email`),
    });
  });
  if (!isAdult(people[0], on)) {
    throw new MemberError("Accounts are for adults (18 and over). A parent can register the family instead.");
  }
  return { household: cleanAddress(v.address), people };
}

// --- Family edits ------------------------------------------------------------

export type Change = { personId?: string; field: string; from: string; to: string };

export type EditResult = {
  address: Address;
  people: StoredPerson[];
  changes: Change[];
};

const CHILD_ADD_RELATIONS = ["son", "daughter", "grandson", "granddaughter", "ward"] as const;

/**
 * Applies a head's or spouse's edit to a household. They may change the
 * address, everyone's phone and email, and children's names and birthdays,
 * and add children. Anything else in the request is ignored. Every other field
 * of each person is kept exactly as it was.
 */
export function applyFamilyEdit(household: StoredHousehold, value: unknown, on = today()): EditResult {
  const v = obj(value);
  const changes: Change[] = [];
  const before: Address = {
    street: str(household.street),
    city: str(household.city),
    state: str(household.state),
    zip: str(household.zip),
  };
  const address = v.address === undefined ? before : cleanAddress(v.address);
  for (const field of ["street", "city", "state", "zip"] as const) {
    if (address[field] !== before[field]) changes.push({ field, from: before[field], to: address[field] });
  }

  const edits = new Map<string, Record<string, unknown>>();
  for (const raw of Array.isArray(v.people) ? v.people : []) {
    const p = obj(raw);
    if (typeof p.id === "string") edits.set(p.id, p);
  }

  const people = (household.people ?? []).map((person) => {
    const edit = edits.get(person.id);
    if (!edit || !isLiving(person)) return person;
    const next: StoredPerson = { ...person };
    const set = (field: string, to: string) => {
      const from = str(person[field]);
      if (to === from) return;
      changes.push({ personId: person.id, field, from, to });
      if (to) next[field] = to;
      else delete next[field];
    };
    if ("phone" in edit) set("phone", text(edit.phone, 50, "Phone"));
    if ("email" in edit) set("email", email(edit.email));
    if (isChild(person, on)) {
      if ("first" in edit) set("first", text(edit.first, 100, "First name", true));
      if ("last" in edit) set("last", text(edit.last, 100, "Last name", true));
      // A birthday without a year is shown as --MM-DD; sent back unchanged, it stays.
      if ("dob" in edit && edit.dob !== birthday(person)) set("dob", day(edit.dob, "Birthday", on));
    }
    return next;
  });

  const added = Array.isArray(v.addChildren) ? v.addChildren : [];
  for (const raw of added) {
    const c = obj(raw);
    const child: StoredPerson = compact({
      id: newPersonId(),
      first: text(c.first, 100, "Child's first name", true),
      last: text(c.last, 100, "Child's last name", true),
      relation: relation(c.relation, CHILD_ADD_RELATIONS),
      dob: day(c.dob, "Child's birthday", on, true),
      status: "active",
    });
    if (ageOn(child.dob!, on) >= 18) {
      throw new MemberError("Adults join with their own account. Use \"Invite a family member\" instead.");
    }
    people.push(child);
    changes.push({ personId: child.id, field: "added", from: "", to: `${child.first} ${child.last}` });
  }
  if (people.length > 60) throw new MemberError("A family can list at most 60 people.");

  return { address, people, changes };
}

// --- Joining a family ---------------------------------------------------------

/** "Add me" when joining through an invite or an approved request. */
export function cleanNewAdult(value: unknown, signedInEmail: string, on = today()): StoredPerson {
  const p = obj(value);
  const person: StoredPerson = compact({
    id: newPersonId(),
    first: text(p.first, 100, "First name", true),
    last: text(p.last, 100, "Last name", true),
    // Nobody makes themselves the head of someone else's family.
    relation: relation(p.relation, RELATIONS.filter((r) => r !== "head")),
    dob: day(p.dob, "Birthday", on, true),
    phone: text(p.phone, 50, "Phone"),
    email: normalizeEmail(signedInEmail),
    status: "active",
  });
  if (ageOn(person.dob!, on) < 18) throw new MemberError("Accounts are for adults (18 and over).");
  return person;
}

export type JoinRequestInput = { parentEmail: string; first: string; last: string; dob: string; phone: string };

export function cleanJoinRequest(value: unknown, on = today()): JoinRequestInput {
  const v = obj(value);
  const parentEmail = email(v.parentEmail, "Your parent's email");
  if (!parentEmail) throw new MemberError("Enter the email your parent uses with the church.");
  const dob = day(v.dob, "Your birthday", on, true);
  if (ageOn(dob, on) < 18) throw new MemberError("Accounts are for adults (18 and over).");
  return {
    parentEmail,
    first: text(v.first, 100, "First name", true),
    last: text(v.last, 100, "Last name", true),
    dob,
    phone: text(v.phone, 50, "Phone"),
  };
}

export function cleanRelationForJoin(value: unknown): Relation {
  return relation(value, RELATIONS.filter((r) => r !== "head"));
}
