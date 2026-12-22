/**
 * Reading and writing the directory from the tools pages, with the Firebase
 * web SDK. Firestore rules decide what each role may do; these helpers only
 * make sure what we send fits them:
 *
 * - no `id` field in any document body (the id is the document's name)
 * - no `undefined` values
 * - household edits go through a transaction that changes only the fields
 *   being fixed, so edits made at the same time on the Families pages aren't
 *   overwritten
 */
import { useEffect, useState } from "react";
import {
    collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, getFirestore, onSnapshot, query, runTransaction, serverTimestamp, setDoc,
    updateDoc, where, writeBatch, type DocumentData, type DocumentReference, type Transaction
} from "firebase/firestore";
import { useAuthController } from "@firecms/core";
import type { DirectoryRequest, HealthMark, Household, Intake, Outsider, PastoralLevels, RequestValues, Tier } from "../types";
import { COLLECTIONS } from "../types";
import { healthDocId } from "../health";
import { withTier } from "../metrics";
import { familyNameOf, headOf, isoDay } from "../people";
import { householdFromOutsider, visitsFromOutsider } from "../outsiders";
import { householdFromIntake, mergeIntake } from "../matching";
import { applyRequest } from "../requests";

// The default app is created (and re-created) by useInitialiseFirebase, so
// look it up when it's needed, never at module load.
const db = () => getFirestore();

/** A copy without `id` and without undefined values (Firestore refuses those). */
export function clean<T extends object>(o: T): DocumentData {
    const { id: _id, ...rest } = o as T & { id?: unknown };
    return JSON.parse(JSON.stringify(rest));
}

const stamp = (email: string) => ({ updatedAt: serverTimestamp(), updatedBy: email });

/** Live documents of a collection, with their ids. Pass null to read nothing (e.g. a role that can't). */
export function useLive<T extends { id: string }>(path: string | null): { docs: T[]; loading: boolean; error?: string } {
    const [state, setState] = useState<{ docs: T[]; loading: boolean; error?: string }>({ docs: [], loading: !!path });
    useEffect(() => {
        if (!path) { setState({ docs: [], loading: false }); return; }
        setState(s => ({ ...s, loading: true }));
        return onSnapshot(collection(db(), path),
            snap => setState({ docs: snap.docs.map(d => ({ ...d.data(), id: d.id }) as T), loading: false }),
            err => setState({ docs: [], loading: false, error: err.message }));
    }, [path]);
    return state;
}

/** How many intake entries wait for review, live. Pass false for a role that can't read them. */
export function usePendingIntakes(enabled: boolean): number {
    const [count, setCount] = useState(0);
    useEffect(() => {
        if (!enabled) { setCount(0); return; }
        return onSnapshot(query(collection(db(), COLLECTIONS.intake), where("status", "==", "pending")),
            snap => setCount(snap.size),
            err => { console.warn("Intake count failed", err); setCount(0); });
    }, [enabled]);
    return count;
}

/** Who is signed in: email (for updatedBy) and a name to show on claims and messages. */
export function useMe(): { email: string; name: string } {
    const { user } = useAuthController();
    const email = user?.email?.toLowerCase() || "";
    return { email, name: user?.displayName || email };
}

/**
 * Change one or more households in one transaction. `fn` gets the current
 * families (by id) and returns, for each family to change, only the fields to
 * change (e.g. `people`).
 */
export async function patchHouseholds(hids: string[], email: string,
    fn: (hs: Record<string, Household>) => Record<string, Partial<Household>>): Promise<void> {
    await runTransaction(db(), async tx => {
        const hs: Record<string, Household> = {};
        for (const hid of [...new Set(hids)]) {
            const snap = await tx.get(doc(db(), COLLECTIONS.households, hid));
            if (!snap.exists()) throw new Error("That family no longer exists.");
            hs[hid] = { ...snap.data(), id: hid } as Household;
        }
        for (const [hid, patch] of Object.entries(fn(hs))) {
            // Keep the saved family name in step whenever the people change.
            const named = patch.people ? { familyName: familyNameOf(patch.people) } : {};
            tx.update(doc(db(), COLLECTIONS.households, hid), { ...clean(patch), ...named, ...stamp(email) });
        }
    });
}

export const patchHousehold = (hid: string, email: string, fn: (h: Household) => Partial<Household> | null) =>
    patchHouseholds([hid], email, hs => { const p = fn(hs[hid]); return p ? { [hid]: p } : {}; });

/** A new household; returns its id. */
export async function createHousehold(h: Omit<Household, "id">, email: string): Promise<string> {
    const ref = doc(collection(db(), COLLECTIONS.households));
    await setDoc(ref, { ...clean(h), familyName: familyNameOf(h.people), createdAt: serverTimestamp(), ...stamp(email) });
    return ref.id;
}

/** Set or clear a Data Health mark (claim, dismissal, or "asked"). */
export async function setHealthMark(key: string, mark: Omit<HealthMark, "key" | "date"> | null): Promise<void> {
    const ref = doc(db(), COLLECTIONS.health, healthDocId(key));
    if (!mark) return deleteDoc(ref);
    await setDoc(ref, clean({ ...mark, key, date: isoDay() }));
}

/** Add an intake entry as a new family, and mark it added, in one batch. Returns the new family's id. */
export async function intakeAdd(d: Intake, email: string): Promise<string> {
    const ref = doc(collection(db(), COLLECTIONS.households));
    const batch = writeBatch(db());
    const h = householdFromIntake(d);
    batch.set(ref, { ...clean(h), familyName: familyNameOf(h.people), createdAt: serverTimestamp(), ...stamp(email) });
    batch.update(doc(db(), COLLECTIONS.intake, d.id), { status: "added", hid: ref.id, resolvedAt: new Date().toISOString() });
    await batch.commit();
    return ref.id;
}

/** Merge an intake entry into a family (new people, and missing details of people already there), and mark it merged. Returns how many of each. */
export async function intakeMerge(d: Intake, hid: string, email: string): Promise<{ added: number; filled: number }> {
    let result = { added: 0, filled: 0 };
    await runTransaction(db(), async tx => {
        const href = doc(db(), COLLECTIONS.households, hid);
        const snap = await tx.get(href);
        if (!snap.exists()) throw new Error("That family no longer exists.");
        const r = mergeIntake({ ...snap.data(), id: hid } as Household, d);
        result = { added: r.added.length, filled: r.filled };
        tx.update(href, {
            people: JSON.parse(JSON.stringify(r.people)),
            familyName: familyNameOf(r.people),
            ...(r.ownerUid ? { ownerUid: r.ownerUid } : {}),
            ...stamp(email)
        });
        tx.update(doc(db(), COLLECTIONS.intake, d.id), { status: "merged", hid, resolvedAt: new Date().toISOString() });
    });
    return result;
}

export async function intakeDismiss(d: Intake): Promise<void> {
    await updateDoc(doc(db(), COLLECTIONS.intake, d.id), { status: "dismissed", resolvedAt: new Date().toISOString() });
}

/** Decide a suggested correction that is still waiting; `decide` returns what else to save on it. */
async function requestDecide(id: string, email: string, decide: (tx: Transaction, r: DirectoryRequest) => Promise<DocumentData>): Promise<void> {
    await runTransaction(db(), async tx => {
        const ref = doc(db(), COLLECTIONS.requests, id);
        const r = (await tx.get(ref)).data() as DirectoryRequest | undefined;
        if (r?.status !== "pending") throw new Error("Someone has already decided this one.");
        tx.update(ref, { ...await decide(tx, r), decidedBy: email, decidedAt: serverTimestamp() });
    });
}

/**
 * Save a correction to the family and mark it approved, all or nothing. `values` is what to save
 * (the reviewer may have edited it), and `seen` is what the directory held on their screen.
 */
export const requestApprove = (id: string, values: RequestValues, seen: RequestValues, email: string) =>
    requestDecide(id, email, async (tx, r) => {
        const href = doc(db(), COLLECTIONS.households, r.hid);
        const snap = await tx.get(href);
        if (!snap.exists()) throw new Error("That family no longer exists.");
        tx.update(href, { ...clean(applyRequest({ ...snap.data(), id: r.hid } as Household, r.personId, values, seen)), ...stamp(email) });
        return { status: "approved", applied: values, replaced: seen };
    });

export const requestReject = (id: string, reason: string, email: string) =>
    requestDecide(id, email, async () => ({ status: "rejected", reason: reason.trim() }));

/** Add someone to "Not in the directory" by hand. */
export async function outsiderAdd(v: { name: string; phone: string; note: string }, by: string): Promise<void> {
    await setDoc(doc(collection(db(), COLLECTIONS.outsiders)), {
        name: v.name.trim(), phone: v.phone.trim(), note: v.note.trim(),
        source: "Added by hand", events: [], status: "open", createdAt: isoDay(), by
    });
}

/** Mark someone as not a parishioner, or move them back to the list. */
export async function outsiderStatus(id: string, status: "open" | "dismissed"): Promise<void> {
    await updateDoc(doc(db(), COLLECTIONS.outsiders, id), { status, resolvedAt: status === "open" ? "" : isoDay() });
}

/**
 * Move someone's visits onto a family and mark them resolved, all or nothing. Refuses an
 * entry someone else already resolved, so visits are never added twice.
 */
async function outsiderResolve(id: string, status: "added" | "linked", email: string,
    family: (tx: Transaction, o: Outsider) => Promise<{ ref: DocumentReference; personId: string; create?: DocumentData }>): Promise<string> {
    return runTransaction(db(), async tx => {
        const oref = doc(db(), COLLECTIONS.outsiders, id);
        const snap = await tx.get(oref);
        const o = { ...snap.data(), id } as Outsider;
        if (!snap.exists() || (o.status || "open") !== "open") throw new Error("Someone has already dealt with this person.");
        const { ref, personId, create } = await family(tx, o);
        const visits = visitsFromOutsider(o, personId, email);
        if (create) tx.set(ref, create);
        for (const visit of visits) tx.set(doc(collection(ref, "visits")), visit);
        tx.update(oref, { status, hid: ref.id, resolvedAt: isoDay() });
        return ref.id;
    });
}

/** Add someone as a new family, with their visits. Returns the family's id. */
export const outsiderCreate = (id: string, email: string) => outsiderResolve(id, "added", email, async (_tx, o) => {
    const h = householdFromOutsider(o, isoDay());
    return {
        ref: doc(collection(db(), COLLECTIONS.households)), personId: h.people[0].id,
        create: { ...clean(h), familyName: familyNameOf(h.people), createdAt: serverTimestamp(), ...stamp(email) }
    };
});

/** Link someone to a family already in the directory, moving their visits to its head. */
export const outsiderLink = (id: string, hid: string, email: string) => outsiderResolve(id, "linked", email, async tx => {
    const ref = doc(db(), COLLECTIONS.households, hid);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("That family no longer exists.");
    return { ref, personId: headOf(snap.data() as Household).id };
});

/** A new intake entry (e.g. from a CSV import sent to the queue). */
export async function createIntake(d: Omit<Intake, "id">): Promise<void> {
    await setDoc(doc(collection(db(), COLLECTIONS.intake)), clean(d));
}

/** Save a sublist; returns its id. */
export async function saveSublist(s: { id?: string; name: string } & Record<string, unknown>): Promise<string> {
    const ref = s.id ? doc(db(), COLLECTIONS.sublists, s.id) : doc(collection(db(), COLLECTIONS.sublists));
    await setDoc(ref, clean(s));
    return ref.id;
}

/**
 * Engagement tiers for the given families, from households/{id}/pastoral/levels.
 * Clergy and admins only. One read per family, so only call it when needed.
 */
export async function loadTiers(hids: string[]): Promise<Record<string, Tier>> {
    const out: Record<string, Tier> = {};
    await Promise.all(hids.map(async hid => {
        const snap = await getDoc(doc(db(), COLLECTIONS.households, hid, "pastoral", "levels"));
        const people = (snap.data() as PastoralLevels | undefined)?.people || {};
        for (const [pid, lv] of Object.entries(people)) if (lv?.tier) out[hid + ":" + pid] = lv.tier;
    }));
    return out;
}

/**
 * Everyone's engagement tier, live, keyed "familyId:personId"; null until loaded. Clergy and
 * admins only, so pass false for servants. One query for the whole parish.
 */
export function useLiveTiers(clergy: boolean): { tiers: Record<string, Tier> | null; error?: string } {
    const [state, setState] = useState<{ tiers: Record<string, Tier> | null; error?: string }>({ tiers: null });
    useEffect(() => {
        if (!clergy) return;
        return onSnapshot(collectionGroup(db(), "pastoral"), snap => {
            const tiers: Record<string, Tier> = {};
            for (const d of snap.docs) {
                const hid = d.ref.parent.parent?.id;
                for (const [pid, lv] of Object.entries((d.data() as PastoralLevels).people || {})) if (lv?.tier) tiers[hid + ":" + pid] = lv.tier;
            }
            setState({ tiers });
        }, err => setState({ tiers: null, error: err.message }));
    }, [clergy]);
    return state;
}

/**
 * Set (or clear, with "") the engagement tier of several people. Each family is its own
 * transaction that reads the saved history first, so nobody's history is overwritten.
 */
export async function setTiers(who: { hid: string; pid: string }[], tier: Tier): Promise<void> {
    const byFamily = new Map<string, string[]>();
    for (const { hid, pid } of who) byFamily.set(hid, [...(byFamily.get(hid) ?? []), pid]);
    const date = isoDay();
    const results = await Promise.allSettled([...byFamily].map(([hid, pids]) => runTransaction(db(), async tx => {
        const ref = doc(db(), COLLECTIONS.households, hid, "pastoral", "levels");
        const saved = ((await tx.get(ref)).data() as PastoralLevels | undefined)?.people || {};
        const people: PastoralLevels["people"] = {};
        for (const pid of pids) {
            const next = withTier(saved[pid], tier, date);
            if (next) people[pid] = next;
        }
        if (Object.keys(people).length) tx.set(ref, { people }, { merge: true });
    })));
    const failed = results.filter(r => r.status === "rejected");
    if (failed.length) {
        console.error("Couldn't save some engagement tiers", failed);
        throw new Error(`${failed.length} of ${results.length} families couldn’t be saved. Try those again.`);
    }
}

const all = async (path: string) => (await getDocs(collection(db(), path))).docs.map(d => ({ id: d.id, ...d.data() }));

/**
 * Everything, for the full backup (clergy and admins): families with their
 * visits and engagement levels, and every other directory collection.
 */
export async function loadBackup(onProgress?: (done: number, total: number) => void): Promise<Record<string, unknown>> {
    const households = await all(COLLECTIONS.households);
    let done = 0;
    const withPrivate = [];
    for (const h of households) {
        const [visits, levels] = await Promise.all([
            all(COLLECTIONS.households + "/" + h.id + "/visits"),
            getDoc(doc(db(), COLLECTIONS.households, h.id, "pastoral", "levels"))
        ]);
        withPrivate.push({ ...h, visits, pastoralLevels: levels.exists() ? levels.data() : null });
        onProgress?.(++done, households.length);
    }
    const [sublists, intake, outsiders, tasks, health, requests] = await Promise.all([
        all(COLLECTIONS.sublists), all(COLLECTIONS.intake), all(COLLECTIONS.outsiders), all(COLLECTIONS.tasks), all(COLLECTIONS.health),
        all(COLLECTIONS.requests)
    ]);
    return { exported: new Date().toISOString(), households: withPrivate, sublists, intake, outsiders, tasks, health, requests };
}
