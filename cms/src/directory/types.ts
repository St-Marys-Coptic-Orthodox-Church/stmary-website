/**
 * The parish directory's data, as stored in Firestore. Moved here from the
 * separate st-mary-directory project. firestore.rules is the source of truth
 * for what may be written; keep the two in step.
 *
 * Dates the directory stores as text use YYYY-MM-DD ("Day").
 */

export type Day = string;

export type Relation =
    | "head" | "spouse" | "son" | "daughter" | "father" | "mother" | "brother" | "sister"
    | "grandfather" | "grandmother" | "grandson" | "granddaughter" | "other" | "ward";

/** Membership status. 'reposed' people are kept but not counted as living. */
export type Status = "active" | "second" | "visitor" | "moved" | "reposed";

/** Which Sunday church: St. Mary's, Archangel Michael's, or both. */
export type Parish = "" | "SMC" | "AMC" | "both";

export type Tier = "" | "Highly engaged" | "Steady" | "Drifting" | "Disconnected";

export const TIERS: Exclude<Tier, "">[] = ["Highly engaged", "Steady", "Drifting", "Disconnected"];

export const VISIT_TYPES = ["Home visit", "Communion", "Hospital", "Phone call", "Meeting at church", "Other"] as const;
export type VisitType = typeof VISIT_TYPES[number];

export const RANKS = ["", "Chanter (Ebsaltos)", "Reader (Anagnostis)", "Subdeacon (Epideacon)", "Deacon", "Archdeacon"] as const;

/** One person, inside a household's `people` list. No engagement data here. */
export type Person = {
    id: string;
    first?: string;
    last?: string;
    nickname?: string;
    copticName?: string;
    relation?: Relation | "";
    sex?: "M" | "F" | "";
    dob?: Day;
    /** Birthday without a year, when the full date isn't known. */
    /** 0-based, as the old app stored it: 0 is January, 11 is December. */
    bmonth?: number | "";
    bday?: number | "";
    approx?: boolean;
    phone?: string;
    email?: string;
    occupation?: string;
    interests?: string;
    rank?: string;
    status?: Status;
    statusHistory?: { status: Status; date: Day }[];
    parish?: Parish;
    ageGroup?: string;
    gradeOverride?: string | number;
    reposeDate?: Day;
    byMarriage?: boolean;
    /** The member's sign-in account, once linked (member phase). */
    uid?: string;
};

/** Collection `households`. Readable by servants, clergy and admins. */
export type Household = {
    id: string;
    street?: string;
    city?: string;
    state?: string;
    zip?: string;
    lat?: number | null;
    lng?: number | null;
    geoPrecision?: string;
    archived?: boolean;
    unlisted?: boolean;
    /**
     * The member account (a person's `uid`) that owns the family on the
     * website: the first member to sign in and link, or whoever ownership
     * passed to. The owner edits the address and the people who haven't signed
     * in, invites, and approves requests. Set by the website's server; the
     * rules let only clergy and admins change it in the CMS.
     */
    ownerUid?: string;
    people?: Person[];
};

/** `households/{id}/visits/{visitId}`. Clergy and admins only. */
export type Visit = {
    id: string;
    date: Day;
    type: VisitType;
    personId?: string;
    notes?: string;
    followUp?: boolean;
    followUpDate?: Day;
    done?: boolean;
    /** Email of whoever logged it. The rules require it to be the writer's own. */
    loggedBy: string;
};

export type PersonLevel = {
    tier: Tier;
    tierDate?: Day;
    tierHistory?: { tier: Tier; date: Day }[];
};

/** `households/{id}/pastoral/levels`. Clergy and admins only. Keyed by person id. */
export type PastoralLevels = {
    people: Record<string, PersonLevel>;
};

/** Collection `directoryTasks`. */
export type Task = {
    id: string;
    text: string;
    due?: Day;
    hid?: string;
    done?: boolean;
    doneAt?: Day;
    doneBy?: string;
    by?: string;
    createdAt?: Day;
};

/** Collection `directorySublists`. Saved filters keep their own extra fields. */
export type Sublist = {
    id: string;
    name: string;
    type?: string;
    archived?: boolean;
    [filter: string]: unknown;
};

/** Collection `directoryIntake`: families waiting for clergy to review. */
export type Intake = {
    id: string;
    household?: Omit<Household, "id" | "people">;
    people?: Person[];
    status?: "pending" | "added" | "merged" | "dismissed";
    source?: string;
    receivedAt?: string;
    jotformId?: string;
    /** The member account that sent it, when it came from website onboarding. */
    uid?: string;
    resolvedAt?: string;
    hid?: string;
    note?: string;
};

/** Collection `directoryOutsiders`: contacts who aren't in the directory. */
export type Outsider = {
    id: string;
    name: string;
    phone?: string;
    note?: string;
    status?: "open" | "added" | "linked" | "dismissed";
    hid?: string;
    events?: unknown[];
    source?: string;
    street?: string;
    city?: string;
    state?: string;
    zip?: string;
    createdAt?: Day;
    resolvedAt?: Day;
    by?: string;
};

/** Collection `directoryHealth`: Data Health claims and dismissals. */
export type HealthMark = {
    key: string;
    state?: "claim" | "dismissed" | "asked";
    by?: string;
    date?: Day;
};

/** What another app may suggest changing: a person's phone and email, and the family's address. */
export type RequestField = "phone" | "email" | "street" | "city" | "state" | "zip";
export type RequestValues = Partial<Record<RequestField, string>>;

/**
 * Collection `directoryRequests`: corrections suggested through the directory API
 * (mcp/src/directoryApi.ts). Only the server adds them; clergy and admins decide them.
 */
export type DirectoryRequest = {
    id: string;
    hid: string;
    personId: string;
    personName: string;
    changes: RequestValues;
    /** What the directory held when the request was sent. */
    before: RequestValues;
    note?: string;
    /** Who noticed it, as the app says. */
    reportedBy: string;
    app: string;
    status: "pending" | "approved" | "rejected";
    createdAt?: { toDate(): Date };
    decidedAt?: { toDate(): Date };
    decidedBy?: string;
    /** On approval: what was saved, and what it replaced. */
    applied?: RequestValues;
    replaced?: RequestValues;
    reason?: string;
};

export const COLLECTIONS = {
    households: "households",
    tasks: "directoryTasks",
    sublists: "directorySublists",
    intake: "directoryIntake",
    outsiders: "directoryOutsiders",
    health: "directoryHealth",
    requests: "directoryRequests"
} as const;
