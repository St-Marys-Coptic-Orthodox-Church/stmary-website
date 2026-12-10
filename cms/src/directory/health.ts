/**
 * Data Health: missing, duplicate and questionable information across the
 * directory. Ported from the old directory app's healthScan, including the
 * completeness score, so the numbers match what the parish is used to.
 */
import type { HealthMark, Household, Intake, Person } from "./types";
import { age, fmtDate, fmtPhone, fullName, live, norm, phoneDigits, EMAIL_RE } from "./people";
import { zipCenter } from "./geo";

export type ListId =
    | "dobKid" | "dobAdult" | "addr" | "phone" | "email" | "head" | "sex" | "sunday"
    | "dupPerson" | "dupAddr" | "dupContact"
    | "ageBad" | "gap" | "phoneBad" | "emailBad" | "zipBad" | "roleOdd" | "junk" | "stale";

export type GroupId = "missing" | "dups" | "odd";

/** How an item can be fixed in place. */
export type FixKind = "dob" | "phone" | "email" | "sex" | "addr" | "open" | "sunday";

/** The 19 checks, in their 3 groups: [id, title, description]. */
export const H_LISTS: [GroupId, string, [ListId, string, string][]][] = [
    ["missing", "Missing information", [
        ["dobKid", "Kids missing birthdays", "Needed for grades and Sunday school."],
        ["dobAdult", "Adults missing birthdays", ""],
        ["addr", "Families missing an address", ""],
        ["phone", "Adults with no phone", ""],
        ["email", "Adults with no email", ""],
        ["head", "Families with no head of household", ""],
        ["sex", "People with sex not set", "Needed for deacon ranks and Sunday school groups."],
        ["sunday", "Families with Sunday church not set", ""]]],
    ["dups", "Possible duplicates", [
        ["dupPerson", "Same person listed twice", "Same name, or same birthday with the same first name, phone, or email."],
        ["dupAddr", "Families at the same address", ""],
        ["dupContact", "Phone or email shared across families", ""]]],
    ["odd", "Questionable data", [
        ["ageBad", "Impossible ages", "A birthday in the future or over 105 years ago."],
        ["gap", "Parent and child too close in age", "Less than 14 years apart."],
        ["phoneBad", "Phone numbers that aren’t 10 digits", ""],
        ["emailBad", "Emails that look wrong", ""],
        ["zipBad", "ZIP codes that aren’t recognized", ""],
        ["roleOdd", "Kids with an occupation, or adults with a grade", ""],
        ["junk", "Names that look like test entries", ""],
        ["stale", "Intake forms waiting over 30 days", ""]]]
];

/** Lists that only clergy and admins see (they need the intake queue). */
export const CLERGY_ONLY_LISTS: ListId[] = ["stale"];

/** The groups and lists someone sees: servants don't get the clergy-only lists. */
export function visibleLists(clergy: boolean): typeof H_LISTS {
    return H_LISTS.map(([g, t, ls]) => [g, t, ls.filter(l => clergy || !CLERGY_ONLY_LISTS.includes(l[0]))]);
}

export type HealthItem = {
    /** "<list>:<item key>", also the key of its claim or dismissal in directoryHealth. */
    key: string;
    h?: Household;
    p?: Person;
    h2?: Household;
    p2?: Person;
    intake?: Intake;
    fix?: FixKind;
    detail?: string;
    /** Its mark in directoryHealth, if any (dismissed items are left out). */
    st?: HealthMark | null;
};

export type HealthScan = {
    L: Record<ListId, HealthItem[]>;
    /** Percent of the expected details that are filled in. */
    score: number;
    total: number;
};

const H_KIDREL = ["son", "daughter", "grandson", "granddaughter", "ward"];

/** A child, for Data Health. Differs from isKid: it also uses relation and grade. */
export function hKid(p: Person, now: Date = new Date()): boolean {
    const a = age(p.dob, now);
    if (a !== null) return a < 18;
    if (p.ageGroup) return p.ageGroup === "Under 18";
    if (p.relation === "head" || p.relation === "spouse") return false;
    return H_KIDREL.includes(p.relation || "") || (p.gradeOverride !== "" && p.gradeOverride != null);
}

const hasBday = (p: Person) => !!p.dob || !!(p.bmonth !== "" && p.bmonth != null && p.bday);

export type ScanInput = {
    households: Household[];
    /** Claims, dismissals and "asked" marks, keyed by their `key`. */
    marks?: Record<string, HealthMark>;
    /** The intake queue. Leave out for servants, who can't read it. */
    intake?: Intake[];
    now?: Date;
};

export function healthScan({ households, marks = {}, intake = [], now = new Date() }: ScanInput): HealthScan {
    const L = {} as Record<ListId, HealthItem[]>;
    H_LISTS.forEach(g => g[2].forEach(l => { L[l[0]] = []; }));
    const add = (id: ListId, it: HealthItem) => {
        it.key = id + ":" + it.key;
        const st = marks[it.key] || null;
        if (st && st.state === "dismissed") return;
        it.st = st;
        L[id].push(it);
    };
    const ageOf = (dob?: string) => age(dob, now);
    const hs = households.filter(h => !h.archived);
    const P: { p: Person; h: Household }[] = [];
    for (const h of hs) for (const p of h.people || []) if (live(p)) P.push({ p, h });

    for (const { p, h } of P) {
        const kid = hKid(p, now), k = h.id + ":" + p.id;
        if (!p.dob && !(p.bmonth !== "" && p.bmonth != null && p.bday)) add(kid ? "dobKid" : "dobAdult", { key: k, h, p, fix: "dob" });
        if (!kid && !p.phone) add("phone", { key: k, h, p, fix: "phone" });
        if (!kid && !p.email) add("email", { key: k, h, p, fix: "email" });
        if (!p.sex) add("sex", { key: k, h, p, fix: "sex" });
        const a = ageOf(p.dob);
        if (p.dob && a !== null && (a < 0 || a > 105)) add("ageBad", { key: k, h, p, fix: "dob", detail: "Birthday " + fmtDate(p.dob) });
        if (p.phone) {
            const d = phoneDigits(p.phone);
            if (d.length !== 10) add("phoneBad", { key: k, h, p, fix: "phone", detail: p.phone });
        }
        if (p.email && !EMAIL_RE.test(String(p.email).trim())) add("emailBad", { key: k, h, p, fix: "email", detail: p.email });
        if (kid && p.occupation) add("roleOdd", { key: k, h, p, detail: "Under 18 with occupation “" + p.occupation + "”" });
        if (!kid && a !== null && a >= 19 && p.gradeOverride !== "" && p.gradeOverride != null) add("roleOdd", { key: k, h, p, detail: "Adult with a grade override" });
        const nm = (p.first || "") + " " + (p.last || "");
        if ((p.first || "").trim().length <= 1 || (p.last || "").trim().length <= 1
            || /\b(test|n\/?a|none|unknown|xxx+)\b/i.test(nm)
            || (nm.replace(/[^A-Za-z]/g, "").length > 3 && nm === nm.toUpperCase()))
            add("junk", { key: k, h, p, detail: nm.trim() || "(no name)" });
    }

    for (const h of hs) {
        const ps = (h.people || []).filter(live);
        if (!ps.length) continue;
        if (!String(h.street || "").trim() || !String(h.zip || "").trim()) add("addr", { key: h.id, h, fix: "addr" });
        else if (!zipCenter(h.zip)) add("zipBad", { key: h.id, h, fix: "addr", detail: "ZIP " + h.zip });
        if (!ps.some(p => p.relation === "head")) add("head", { key: h.id, h, fix: "open" });
        if (ps.some(p => !p.parish)) add("sunday", { key: h.id, h, fix: "sunday" });
        const head = ps.find(p => p.relation === "head"), ha = head ? ageOf(head.dob) : null;
        if (head && ha !== null) for (const c of ps) if (["son", "daughter"].includes(c.relation || "") && !c.byMarriage) {
            const ca = ageOf(c.dob);
            if (ca !== null && ha - ca < 14) add("gap", { key: h.id + ":" + c.id, h, p: c, detail: fullName(head).trim() + " is " + ha + ", " + c.first + " is " + ca });
        }
    }

    type PH = { p: Person; h: Household };
    const pairs = new Set<string>();
    const bucket = <T, >(m: Record<string, T[]>, k: string, x: T) => { if (!k) return; (m[k] = m[k] || []).push(x); };
    const byName: Record<string, PH[]> = {}, byDob: Record<string, PH[]> = {}, byPhone: Record<string, PH[]> = {}, byEmail: Record<string, PH[]> = {};
    for (const x of P) {
        bucket(byName, norm(x.p.first + " " + x.p.last), x);
        if (x.p.dob) bucket(byDob, x.p.dob, x);
        const d = phoneDigits(x.p.phone);
        if (d.length >= 7) bucket(byPhone, d, x);
        if (x.p.email) bucket(byEmail, norm(x.p.email), x);
    }
    const pairKey = (a: PH, b: PH) => [a.h.id + ":" + a.p.id, b.h.id + ":" + b.p.id].sort().join("|");
    const tryPair = (a: PH, b: PH, why: string) => {
        if (a.p === b.p) return;
        const k = pairKey(a, b);
        if (pairs.has(k)) return;
        pairs.add(k);
        add("dupPerson", { key: k, h: a.h, p: a.p, h2: b.h, p2: b.p, detail: why });
    };
    for (const g of Object.values(byName)) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) tryPair(g[i], g[j], "Same name");
    for (const g of Object.values(byDob)) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const a = g[i].p, b = g[j].p;
        if (norm(a.first) === norm(b.first) || (phoneDigits(a.phone).length >= 7 && phoneDigits(a.phone) === phoneDigits(b.phone)) || (a.email && norm(a.email) === norm(b.email)))
            tryPair(g[i], g[j], "Same birthday (" + fmtDate(a.dob) + ")");
    }
    const cpairs = new Set<string>();
    for (const [m, label] of [[byPhone, "phone"], [byEmail, "email"]] as [Record<string, PH[]>, string][]) {
        for (const g of Object.values(m)) {
            const fams = [...new Set(g.map(x => x.h.id))];
            if (fams.length < 2) continue;
            for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
                const a = g[i], b = g[j];
                if (a.h === b.h) continue;
                const k = pairKey(a, b);
                if (pairs.has(k) || cpairs.has(k)) continue;
                cpairs.add(k);
                add("dupContact", { key: k, h: a.h, p: a.p, h2: b.h, p2: b.p, detail: "Same " + label + ": " + (label === "phone" ? a.p.phone : a.p.email) });
            }
        }
    }
    const byAddr: Record<string, Household[]> = {};
    for (const h of hs) {
        if (!(h.people || []).some(live)) continue;
        const k = norm(h.street).replace(/\b(apt|unit|suite|ste)\b.*$/, "").trim();
        if (k && h.zip) bucket(byAddr, k + "|" + String(h.zip).slice(0, 5), h);
    }
    for (const g of Object.values(byAddr)) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++)
        add("dupAddr", { key: [g[i].id, g[j].id].sort().join("|"), h: g[i], h2: g[j], detail: g[i].street });

    const old = now.getTime() - 30 * 864e5;
    for (const d of intake) if (d.status === "pending" && d.receivedAt && Date.parse(d.receivedAt) < old) {
        const hd = (d.people || [])[0] || ({} as Person);
        add("stale", { key: d.id, intake: d, detail: fullName(hd).trim() + ", received " + fmtDate(d.receivedAt) });
    }

    for (const id in L) L[id as ListId].sort((a, b) =>
        (Number(!!a.st) - Number(!!b.st)) || (Number(!!hContact(b, now).phone) - Number(!!hContact(a, now).phone)));

    let need = 0, have = 0;
    for (const { p } of P) {
        const kid = hKid(p, now);
        const f = [hasBday(p), !!p.sex, !!p.parish];
        if (!kid) f.push(!!p.phone, !!p.email);
        need += f.length;
        have += f.filter(Boolean).length;
    }
    for (const h of hs) {
        if (!(h.people || []).some(live)) continue;
        need++;
        if (String(h.street || "").trim() && String(h.zip || "").trim()) have++;
    }
    return { L, score: need ? Math.round(have / need * 100) : 100, total: Object.values(L).reduce((n, a) => n + a.length, 0) };
}

/** Who to contact about an item: the person if they're an adult with a phone, else the head, spouse or another adult. */
export function hContact(it: HealthItem, now: Date = new Date()): Person | Partial<Person> {
    const h = it.h;
    if (!h) return {};
    const p = it.p;
    if (p && !hKid(p, now) && p.phone) return p;
    const ps = (h.people || []).filter(live);
    return ps.find(x => x.relation === "head" && x.phone) || ps.find(x => x.relation === "spouse" && x.phone)
        || ps.find(x => !hKid(x, now) && x.phone) || {};
}

/** What a family is missing, in words for a message ("Sara's birthday", "your home address"). */
export function hNeeds(h: Household, scan: HealthScan): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const id of ["dobKid", "dobAdult", "email", "phone", "addr"] as ListId[]) for (const it of scan.L[id]) if (it.h === h) {
        const who = it.p ? it.p.first : "";
        const t = id === "dobKid" || id === "dobAdult" ? who + "’s birthday" : id === "email" ? who + "’s email"
            : id === "phone" ? who + "’s phone number" : "your home address";
        if (!seen.has(t)) { seen.add(t); out.push(t); }
    }
    return out;
}

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A friendly text asking a family for what's missing. */
export function hMsg(it: HealthItem, scan: HealthScan, me: string, now: Date = new Date()): string {
    const c = hContact(it, now);
    const needs = it.h ? hNeeds(it.h, scan) : [];
    const list = needs.length ? (needs.length === 1 ? needs[0] : needs.slice(0, -1).join(", ") + " and " + needs[needs.length - 1]) : "a few details for your family";
    const mine = c.first ? list.replace(new RegExp("\\b" + reEsc(c.first) + "’s ", "g"), "your ") : list;
    return "Hi " + (c.first || "") + ", this is " + (me || "a servant") + " from St. Mary’s. We’re updating our church directory. Could you send " + mine + "? Thank you and God bless!";
}

/** The directoryHealth document id for a key. Same as the old app, so moved-over marks still match. */
export const healthDocId = (key: string) => key.replace(/[^A-Za-z0-9_\-.~:@+|]/g, "_").replace(/\|/g, "+");

/** The claim key for a whole list. */
export const claimKey = (list: ListId) => "claim:" + list;

/** Label for the dismiss button in each group. */
export const dismissLabel = (g: GroupId) => g === "dups" ? "Not a duplicate" : g === "odd" ? "Looks fine" : "Not applicable";

/**
 * Merging a duplicate person: the kept record, with details it is missing
 * copied from the duplicate.
 */
export function mergePerson(keep: Person, dup: Person): Person {
    const merged: Person = { ...keep };
    const fields: (keyof Person)[] = ["dob", "sex", "phone", "email", "occupation", "copticName", "nickname", "rank",
        "interests", "parish", "ageGroup", "bmonth", "bday", "uid"];
    for (const f of fields) {
        const mv = merged[f], dv = dup[f];
        if ((mv === "" || mv == null) && dv !== "" && dv != null) (merged as Record<string, unknown>)[f] = dv;
    }
    return merged;
}

/** A value typed into a Data Health fix, checked and tidied the way the old app did. */
export type FixField = "dob" | "phone" | "email" | "sex";

export function checkFix(field: FixField, raw: string): { value: string } | { error: string } {
    const v = String(raw ?? "").trim();
    if (!v) return { error: "Enter a value first." };
    if (field === "email" && !EMAIL_RE.test(v)) return { error: "That email doesn’t look right." };
    if (field === "phone") return phoneDigits(v).length === 10 ? { value: fmtPhone(v) } : { error: "Phone numbers need 10 digits." };
    if (field === "dob" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: "Use a full date of birth." };
    if (field === "sex" && v !== "M" && v !== "F") return { error: "Choose male or female." };
    return { value: v };
}

/** A family's people with one person's field set. */
export const setPersonField = (people: Person[], pid: string, field: FixField, value: string): Person[] =>
    people.map(p => p.id === pid ? { ...p, [field]: value } : p);

/** A family's people with the same Sunday church for everyone still living there. */
export const setFamilyParish = (people: Person[], parish: Person["parish"]): Person[] =>
    people.map(p => live(p) ? { ...p, parish } : p);

/** A family's people with one person made head of household (anyone else marked head becomes "other"). */
export const setHead = (people: Person[], pid: string): Person[] =>
    people.map(p => p.id === pid ? { ...p, relation: "head" } : p.relation === "head" ? { ...p, relation: "other" } : p);

/**
 * Who could take over when the family's head has reposed or moved away: the other living
 * members (by position, since someone just added has no id yet). Empty when nobody needs to.
 */
export function headCandidates(people: Person[]): number[] {
    if (!people.some(p => p.relation === "head") || people.some(p => p.relation === "head" && live(p))) return [];
    return people.flatMap((p, i) => live(p) ? [i] : []);
}

/**
 * "Same person": keep one record, copy over what it's missing from the
 * duplicate, and remove the duplicate. A family left with nobody is archived.
 * Returns the people (and archived flag) to save for each family touched.
 */
export function mergeDuplicate(keepH: Household, keepPid: string, dupH: Household, dupPid: string):
    { hid: string; people: Person[]; archived?: boolean }[] {
    const kp = (keepH.people || []).find(p => p.id === keepPid);
    const dp = (dupH.people || []).find(p => p.id === dupPid);
    if (!kp || !dp) return [];
    const merged = mergePerson(kp, dp);
    if (keepH.id === dupH.id)
        return [{ hid: keepH.id, people: (keepH.people || []).filter(p => p.id !== dupPid).map(p => p.id === keepPid ? merged : p) }];
    const rest = (dupH.people || []).filter(p => p.id !== dupPid);
    return [
        { hid: keepH.id, people: (keepH.people || []).map(p => p.id === keepPid ? merged : p) },
        { hid: dupH.id, people: rest, ...(rest.length ? {} : { archived: true }) }
    ];
}
