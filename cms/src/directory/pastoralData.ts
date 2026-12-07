/**
 * Loads families with their visits and engagement levels for the dashboard
 * and visits pages, and writes visits. Clergy and admins only: the Firestore
 * rules refuse these reads for anyone else.
 */
import { useCallback, useEffect, useState } from "react";
import { getApp } from "firebase/app";
import {
    addDoc,
    collection,
    collectionGroup,
    doc,
    type Firestore,
    getDoc,
    getDocs,
    getFirestore,
    updateDoc
} from "firebase/firestore";
import { COLLECTIONS, type Day, type Household, type PersonLevel, type Visit, type VisitType } from "./types";
import type { Family } from "./metrics";

// FireCMS initialises the default Firebase app, so this is the same project.
const db = (): Firestore => getFirestore(getApp());

const householdOf = (path: string) => path.split("/")[1];

async function loadFamilies(): Promise<Family[]> {
    const fs = db();
    const households = await getDocs(collection(fs, COLLECTIONS.households));
    const visits = new Map<string, Visit[]>();
    const levels = new Map<string, Record<string, PersonLevel>>();

    try {
        // Two queries for the whole parish (needs the collection-group rules).
        const [visitSnap, levelSnap] = await Promise.all([
            getDocs(collectionGroup(fs, "visits")),
            getDocs(collectionGroup(fs, "pastoral"))
        ]);
        for (const d of visitSnap.docs) {
            if (!d.ref.path.startsWith(`${COLLECTIONS.households}/`)) continue;
            const hid = householdOf(d.ref.path);
            visits.set(hid, [...(visits.get(hid) ?? []), { ...(d.data() as Omit<Visit, "id">), id: d.id }]);
        }
        for (const d of levelSnap.docs) {
            if (d.id !== "levels" || !d.ref.path.startsWith(`${COLLECTIONS.households}/`)) continue;
            levels.set(householdOf(d.ref.path), (d.get("people") ?? {}) as Record<string, PersonLevel>);
        }
    } catch (e) {
        // Rules without the collection-group matches: read each family instead.
        if ((e as { code?: string }).code !== "permission-denied") throw e;
        console.warn("Collection-group read refused; loading visits family by family.");
        await Promise.all(households.docs.map(async h => {
            const [v, l] = await Promise.all([
                getDocs(collection(fs, COLLECTIONS.households, h.id, "visits")),
                getDoc(doc(fs, COLLECTIONS.households, h.id, "pastoral", "levels"))
            ]);
            visits.set(h.id, v.docs.map(d => ({ ...(d.data() as Omit<Visit, "id">), id: d.id })));
            levels.set(h.id, (l.get("people") ?? {}) as Record<string, PersonLevel>);
        }));
    }

    return households.docs.map(h => ({
        household: { ...(h.data() as Omit<Household, "id">), id: h.id },
        visits: visits.get(h.id) ?? [],
        levels: levels.get(h.id) ?? {}
    }));
}

/** Families with their pastoral data, plus a way to load them again. */
export function usePastoralData() {
    const [families, setFamilies] = useState<Family[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);

    const reload = useCallback(async () => {
        setLoading(true);
        try {
            setFamilies(await loadFamilies());
            setError(null);
        } catch (e) {
            console.error(e);
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        reload();
    }, [reload]);

    return { families, error, loading, reload };
}

export type NewVisit = {
    householdId: string;
    personId: string;
    type: VisitType;
    date: Day;
    notes: string;
    /** Set when a follow-up is needed. */
    followUpDate?: Day;
};

/** Adds a visit. `loggedBy` must be the signed-in user's email; the rules check it. */
export async function logVisit(visit: NewVisit, loggedBy: string): Promise<void> {
    const data: Omit<Visit, "id"> = {
        date: visit.date,
        type: visit.type,
        personId: visit.personId,
        notes: visit.notes.trim(),
        followUp: !!visit.followUpDate,
        followUpDate: visit.followUpDate ?? "",
        done: false,
        loggedBy: loggedBy.toLowerCase()
    };
    await addDoc(collection(db(), COLLECTIONS.households, visit.householdId, "visits"), data);
}

export async function markFollowUpDone(householdId: string, visitId: string): Promise<void> {
    await updateDoc(doc(db(), COLLECTIONS.households, householdId, "visits", visitId), { done: true });
}
