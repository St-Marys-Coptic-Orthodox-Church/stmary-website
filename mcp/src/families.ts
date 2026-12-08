import { getFirestore } from "firebase-admin/firestore";

// Read-only views of the parish directory (households). Street addresses of unlisted families
// are withheld, and website-account links (uid, ownerUid), map pins, pastoral visits and
// engagement levels are never returned.

type Person = {
    id?: string; first?: string; last?: string; nickname?: string; copticName?: string; relation?: string;
    byMarriage?: boolean; sex?: string; dob?: string; bmonth?: number | ""; bday?: number | ""; ageGroup?: string;
    gradeOverride?: number | string; phone?: string; email?: string; occupation?: string; rank?: string;
    status?: string; statusHistory?: { status: string; date: string }[]; parish?: string; reposeDate?: string;
};
type Household = {
    id: string; familyName?: string; street?: string; city?: string; state?: string; zip?: string;
    archived?: boolean; unlisted?: boolean; people?: Person[];
};

export const STATUS_LABELS: Record<string, string> = {
    active: "1st Church", second: "2nd Church", visitor: "Visitor", moved: "Moved away", reposed: "Reposed"
};
const statusOf = (p: Person) => p.status || "active";
const current = (p: Person) => statusOf(p) !== "moved" && statusOf(p) !== "reposed";
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9@.]+/g, " ").trim();
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function age(dob: string | undefined, now: Date): number | null {
    if (!dob) return null;
    const d = new Date(dob + "T12:00:00");
    let a = now.getFullYear() - d.getFullYear();
    if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
    return isNaN(a) ? null : a;
}

/** School grade from the override or the September 1 cutoff, as the CMS works it out. */
export function grade(p: Person, now: Date = new Date()): string | null {
    let g: number | null = null;
    if (p.gradeOverride !== undefined && p.gradeOverride !== null && p.gradeOverride !== "") g = Number(p.gradeOverride);
    else if (p.dob) {
        const sy = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
        const d = new Date(p.dob + "T12:00:00"), cut = new Date(sy, 8, 1);
        let a = cut.getFullYear() - d.getFullYear();
        if (cut.getMonth() < d.getMonth() || (cut.getMonth() === d.getMonth() && cut.getDate() < d.getDate())) a--;
        g = a - 5 < -1 || a - 5 > 12 ? null : a - 5;
    }
    if (g === null || isNaN(g)) return null;
    return g < 0 ? "Pre-K" : g === 0 ? "Kindergarten" : `Grade ${g}`;
}

function birthday(p: Person): string | null {
    if (p.dob) return p.dob;
    if (p.bmonth !== undefined && p.bmonth !== "" && p.bday) return `${MONTHS[Number(p.bmonth)]} ${p.bday}`;
    return null;
}

async function allHouseholds(): Promise<Household[]> {
    const snap = await getFirestore().collection("households").get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }) as Household);
}

function matches(h: Household, query: string): boolean {
    const words = norm(query).split(" ").filter(Boolean);
    if (!words.length) return true;
    const ps = h.people || [];
    const q = digits(query);
    if (q.length >= 4 && ps.some(p => digits(p.phone).includes(q))) return true;
    const text = norm([h.familyName, h.city, ...ps.flatMap(p => [p.first, p.last, p.nickname, p.email])].join(" "));
    return words.every(w => text.includes(w));
}

export async function searchFamilies(args: {
    query?: string; status?: string; parish?: string; includeArchived: boolean; limit: number; offset: number;
}) {
    const found = (await allHouseholds())
        .filter(h => args.includeArchived || !h.archived)
        .filter(h => !args.query || matches(h, args.query))
        .filter(h => !args.status || (h.people || []).some(p => statusOf(p) === args.status))
        .filter(h => !args.parish || (h.people || []).filter(current).some(p => p.parish === args.parish || (p.parish === "both" && args.parish !== "both")))
        .sort((a, b) => (a.familyName || "").localeCompare(b.familyName || ""));
    const membersByStatus: Record<string, number> = {};
    for (const h of found) for (const p of h.people || []) {
        const label = STATUS_LABELS[statusOf(p)] ?? statusOf(p);
        membersByStatus[label] = (membersByStatus[label] ?? 0) + 1;
    }
    return {
        totalFamilies: found.length,
        membersByStatus,
        offset: args.offset,
        families: found.slice(args.offset, args.offset + args.limit).map(h => ({
            id: h.id,
            family: h.familyName || "(no name)",
            city: h.city || null,
            archived: !!h.archived,
            members: (h.people || []).map(p => ({
                name: [p.first, p.last].filter(Boolean).join(" "),
                relation: p.relation || null,
                status: STATUS_LABELS[statusOf(p)] ?? statusOf(p)
            }))
        })),
        ...(found.length > args.offset + args.limit ? { more: `Use offset ${args.offset + args.limit} for the next page.` } : {})
    };
}

export async function familyDetail(id: string) {
    const snap = await getFirestore().collection("households").doc(id).get();
    if (!snap.exists) return null;
    const h = { id, ...snap.data() } as Household;
    const now = new Date();
    return {
        id,
        family: h.familyName || "(no name)",
        address: h.unlisted
            ? { withheld: "Unlisted family: street address not shared", city: h.city || null, state: h.state || null }
            : { street: h.street || null, city: h.city || null, state: h.state || null, zip: h.zip || null },
        archived: !!h.archived,
        unlisted: !!h.unlisted,
        people: (h.people || []).map(p => ({
            name: [p.first, p.last].filter(Boolean).join(" "),
            nickname: p.nickname || null,
            baptismalName: p.copticName || null,
            relation: p.relation || null,
            inLaw: !!p.byMarriage,
            status: STATUS_LABELS[statusOf(p)] ?? statusOf(p),
            statusHistory: (p.statusHistory || []).map(s => ({ status: STATUS_LABELS[s.status] ?? s.status, date: s.date })),
            sundayChurch: p.parish === "both" ? "SMC and AMC" : p.parish || null,
            birthday: birthday(p),
            age: age(p.dob, now),
            ageGroup: p.dob ? null : p.ageGroup || null,
            grade: grade(p, now),
            phone: p.phone || null,
            email: p.email || null,
            occupation: p.occupation || null,
            deaconRank: p.rank || null,
            reposeDate: p.reposeDate || null
        }))
    };
}
