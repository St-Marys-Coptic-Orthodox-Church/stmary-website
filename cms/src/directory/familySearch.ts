import { collection, getFirestore, onSnapshot, type Unsubscribe } from "firebase/firestore";
import type { FirestoreTextSearchControllerBuilder } from "@firecms/firebase";
import { COLLECTIONS, type Household } from "./types";
import { familyName } from "./helpers";

/**
 * Search for the Families list: finds a family by the name of anyone in it
 * (first, last, nickname, Coptic name), not just by the fields stored at the
 * top of the family document. The index is built in the browser from the
 * families the signed-in person can already read, so nothing extra is stored.
 */

/** Lowercase, without accents or punctuation, single-spaced. */
export function normalize(s: string): string {
    return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
        .replace(/['’`.-]/g, "").replace(/[^a-z0-9؀-ۿ]+/g, " ").trim();
}

/** Everything a family can be found by, as normalized words. */
export function searchTextOf(h: Partial<Household>): string {
    const parts: string[] = [familyName({ people: h.people })];
    for (const p of h.people || []) {
        parts.push(p.first || "", p.last || "", p.nickname || "", p.copticName || "");
    }
    return normalize(parts.join(" "));
}

/**
 * Ids of the families matching every word of the search, best first:
 * a match on the family name, then on anyone's name.
 */
export function searchFamilies(index: { id: string; text: string; family: string }[], query: string, limit = 80): string[] {
    const words = normalize(query).split(" ").filter(Boolean);
    if (!words.length) return [];
    const hits = index.filter(e => words.every(w => e.text.split(" ").some(t => t.startsWith(w))));
    const score = (e: { family: string }) => words.some(w => e.family.startsWith(w)) ? 0 : 1;
    return hits.sort((a, b) => score(a) - score(b) || a.family.localeCompare(b.family)).slice(0, limit).map(e => e.id);
}

export const familySearchControllerBuilder: FirestoreTextSearchControllerBuilder = ({ firebaseApp }) => {
    let index: { id: string; text: string; family: string }[] = [];
    let stop: Unsubscribe | undefined;
    return {
        init: ({ path }) => {
            if (path !== COLLECTIONS.households) return Promise.resolve(false);
            if (stop) return Promise.resolve(true);
            return new Promise<boolean>((resolve, reject) => {
                stop = onSnapshot(collection(getFirestore(firebaseApp), COLLECTIONS.households), snap => {
                    index = snap.docs.map(d => {
                        const h = d.data() as Household;
                        return { id: d.id, text: searchTextOf(h), family: normalize(familyName(h)) };
                    });
                    resolve(true);
                }, e => { stop = undefined; reject(e); });
            });
        },
        search: async ({ searchString, path }) =>
            path === COLLECTIONS.households ? searchFamilies(index, searchString) : undefined
    };
};
