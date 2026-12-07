/**
 * Member sign-in, as clergy and admins see it in the CMS. The member records
 * (links, requests, notices) are closed to browsers, so the CMS reads and
 * decides them through the website's clergy endpoint, /api/member/clergy,
 * with the signed-in user's Firebase ID token. Only pure helpers and the call
 * itself live here, so they can be tested without a browser.
 */
import type { Household, Person } from "./types";

/** Where the Member activity page lives in the CMS. */
export const MEMBER_ACTIVITY_PATH = "directory/member-activity";

/** A notice from memberEvents: someone linked, joined, or ownership moved. */
export type MemberEvent = {
    id: string;
    type: string;
    email: string;
    hid: string;
    /** Null when there's no link to undo (ownership passed by clergy). */
    personId: string | null;
    name: string;
    by: string;
    at: string;
    undone: boolean;
};

/** "Is this them?" for a family with no owner. */
export type NameMatch = {
    id: string;
    name: string;
    email: string;
    personId: string;
    personName: string;
    /** The person is the head or spouse. */
    transfer: boolean;
    hid: string;
    familyName: string;
    createdAt: string | null;
};

/** "My parent is already registered", for a family with no owner. */
export type JoinRequest = {
    id: string;
    first: string;
    last: string;
    email: string;
    parentEmail: string;
    hid: string;
    familyName: string;
    archived: boolean;
    createdAt: string | null;
    /** Listed adults nobody has linked (never the head or spouse). */
    people: { id: string; name: string }[];
};

/** An invitee who says they're the head or spouse, in a family with no owner. */
export type TransferRequest = {
    id: string;
    email: string;
    hid: string;
    familyName: string;
    archived: boolean;
    personId: string;
    personName: string;
    createdAt: string | null;
};

export type ClergyActivity = {
    events: MemberEvent[];
    nameMatches: NameMatch[];
    joinRequests: JoinRequest[];
    transferRequests: TransferRequest[];
};

/** What the CMS can ask the clergy endpoint to do. */
export type ClergyAction =
    | { undo: string }
    | { transfer: { hid: string; personId: string } }
    | { nameMatch: { id: string; approve: boolean } }
    | { joinRequest: { id: string; approve: boolean; personId?: string; relation?: string } }
    | { transferRequest: { id: string; approve: boolean } };

export class ClergyApiError extends Error {
    constructor(message: string, readonly status: number) {
        super(message);
        this.name = "ClergyApiError";
    }
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Calls the clergy endpoint. Throws a ClergyApiError with a message fit to
 * show: the endpoint's own `{ error }`, or what went wrong reaching it.
 */
export async function callClergy<T>(
    base: string,
    token: string | null | undefined,
    action?: ClergyAction,
    fetchImpl: Fetch = (input, init) => fetch(input, init)
): Promise<T> {
    if (!token) throw new ClergyApiError("You're signed out. Sign in again, then try again.", 401);
    let res: Response;
    try {
        res = await fetchImpl(`${base}/api/member/clergy`, {
            method: action ? "POST" : "GET",
            headers: { Authorization: `Bearer ${token}`, ...(action ? { "Content-Type": "application/json" } : {}) },
            body: action ? JSON.stringify(action) : undefined,
            cache: "no-store"
        });
    } catch {
        throw new ClergyApiError(`Couldn't reach the website (${base}). Check your connection and try again.`, 0);
    }
    const text = await res.text().catch(() => "");
    let body: unknown = null;
    try {
        body = text ? JSON.parse(text) : null;
    } catch {
        body = null;
    }
    if (!res.ok) {
        const error = (body as { error?: unknown } | null)?.error;
        throw new ClergyApiError(
            typeof error === "string" && error ? error : `The website answered with an error (HTTP ${res.status}).`,
            res.status
        );
    }
    if (body === null) throw new ClergyApiError("The website sent an answer the CMS couldn't read.", res.status);
    return body as T;
}

/** How an account came to be linked, from a notice's type. */
export function howLinked(type: string): string {
    switch (type) {
        case "linked": return "Email";
        case "linked-intake": return "Sign-up approved";
        case "joined-invite": return "Invite";
        case "joined-request": return "Join request";
        case "joined-name-match": return "Name match";
        case "owner-transfer": return "Transfer";
        case "owner-by-clergy": return "Ownership set by clergy";
        default: return type;
    }
}

/** Whether the endpoint can undo a notice: a link or join not undone yet. */
export function canUndo(event: Pick<MemberEvent, "undone" | "personId">): boolean {
    return !event.undone && event.personId !== null;
}

/** "Dec 6, 2026, 3:15 PM", or "" for no time. */
export function formatWhen(iso: string | null | undefined, locale?: string): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString(locale, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Everything waiting for a decision, for the tab's count. */
export function waitingCount(a: Pick<ClergyActivity, "nameMatches" | "joinRequests" | "transferRequests">): number {
    return a.nameMatches.length + a.joinRequests.length + a.transferRequests.length;
}

const isCurrent = (p: Person) => p.status !== "reposed" && p.status !== "moved";

export type FamilyAccounts = {
    /** People with a website account, and whether each is the owner. */
    linked: { person: Person; owner: boolean }[];
    /** The owner, if the family has one still linked and living (as the website decides). */
    owner: Person | null;
    /** An owner is recorded, but that account is no longer linked here (unlinked, or reposed). */
    ownerGone: boolean;
    /** Who ownership can pass to: linked, current members other than the owner. */
    candidates: Person[];
};

/** A family's website accounts and owner, as the website sees them (lib/members/logic.ts ownerUid). */
export function familyAccounts(h: Pick<Household, "ownerUid" | "people" | "archived">): FamilyAccounts {
    const people = (h.people ?? []).filter(p => p && p.uid);
    const ownerUid = typeof h.ownerUid === "string" && h.ownerUid ? h.ownerUid : null;
    const owner = !h.archived && ownerUid
        ? people.find(p => p.uid === ownerUid && p.status !== "reposed") ?? null
        : null;
    return {
        linked: people.map(person => ({ person, owner: !!owner && person.uid === owner.uid })),
        owner,
        ownerGone: !!ownerUid && !owner,
        candidates: h.archived ? [] : people.filter(p => isCurrent(p) && p.uid !== owner?.uid)
    };
}
