import { buildCollection, buildProperty } from "@firecms/core";
import type { EntityCollection, EntityOnPreSaveProps, ViewMode } from "@firecms/core";
import type { Role } from "../roles";
import { DayField } from "./DayField";
import { addressLine, DAY_PATTERN, emailOf, uid } from "./helpers";
import { familySummary, famName, isoDay } from "./people";
import { accountsView } from "./AccountsView";
import { levelsView } from "./LevelsView";
import { prepareFamilySave } from "./familySave";
import { PersonField } from "./PersonField";
import { FamilyField, FamilyPreview } from "./FamilyField";
import type { Household, Status, Task, Visit } from "./types";
import { COLLECTIONS, RANKS, VISIT_TYPES } from "./types";

// Families, people and tasks. Field names and stored values match the old
// directory app, so its data opens here unchanged. firestore.rules decides what
// may be written: `isValidHousehold` allows only the household fields below.

/** A household document as stored: the type's fields plus who changed it and when. */
type HouseholdDoc = Omit<Household, "id"> & {
    createdAt?: Date;
    updatedAt?: Date;
    updatedBy?: string | null;
    /** The head's last name, saved for titles and cards (see famName). */
    familyName?: string;
};

export const relationEnum: Record<string, string> = {
    head: "Head of household",
    spouse: "Spouse",
    son: "Son",
    daughter: "Daughter",
    father: "Father",
    mother: "Mother",
    brother: "Brother",
    sister: "Sister",
    grandfather: "Grandfather",
    grandmother: "Grandmother",
    grandson: "Grandson",
    granddaughter: "Granddaughter",
    other: "Other relative",
    ward: "Guardian or ward"
};

const statusEnum: Record<Status, string> = {
    active: "1st Church",
    second: "2nd Church",
    visitor: "Visitor",
    moved: "Moved away",
    reposed: "Reposed"
};

const parishEnum = {
    SMC: "St. Mary's",
    AMC: "Archangel Michael's",
    both: "Both"
};

// The old app stored the month as 0 (January) to 11 (December).
const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December"];

const AGE_GROUPS = ["Under 18", "18 to 29", "30 to 50", "51 to 60", "60+"];

const rankEnum = Object.fromEntries(RANKS.filter(Boolean).map(r => [r, r]));

/**
 * Phones and small tablets open the families list as cards, which fit the screen; the table is
 * wider than the screen there. Below 1024px is where FireCMS itself switches to its small
 * layout. Someone who picks a view keeps it: FireCMS remembers their choice over this default.
 */
const smallScreenViewMode = (): ViewMode =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches ? "cards" : "table";

const dayProperty = (name: string, description?: string) => buildProperty({
    name,
    description,
    dataType: "string",
    // No format check here: the picker only produces YYYY-MM-DD or blank, and
    // the old app stored blank dates as "", which a pattern check would refuse.
    Field: DayField
});

const personProperties = {
    id: {
        name: "Person ID",
        description: "Set automatically when the family is saved. Visits and engagement levels refer to it.",
        dataType: "string",
        readOnly: true
    },
    first: { name: "First name", dataType: "string", validation: { max: 100 } },
    last: { name: "Last name", dataType: "string", validation: { max: 100 } },
    nickname: { name: "Nickname", dataType: "string", validation: { max: 100 } },
    copticName: { name: "Baptismal or Coptic name", dataType: "string", validation: { max: 100 } },
    relation: { name: "Relation", dataType: "string", enumValues: relationEnum },
    byMarriage: { name: "Related by marriage (in-law)", dataType: "boolean" },
    sex: { name: "Sex", dataType: "string", enumValues: { M: "Male", F: "Female" } },
    dob: dayProperty("Birthday"),
    bmonth: {
        name: "Birthday month",
        description: "When the full birthday isn't known.",
        dataType: "number",
        enumValues: MONTHS.map((label, id) => ({ id, label }))
    },
    bday: { name: "Birthday day", dataType: "number", validation: { min: 1, max: 31, integer: true } },
    ageGroup: {
        name: "Age group",
        description: "When the birthday isn't known.",
        dataType: "string",
        enumValues: Object.fromEntries(AGE_GROUPS.map(g => [g, g]))
    },
    approx: { name: "Approximate", description: "Kept from the old directory.", dataType: "boolean" },
    gradeOverride: {
        name: "Grade override",
        description: "Only if the grade worked out from the birthday is wrong. -1 is Pre-K, 0 is Kindergarten.",
        dataType: "number",
        validation: { min: -1, max: 12, integer: true }
    },
    phone: { name: "Phone", dataType: "string", validation: { max: 50 } },
    email: { name: "Email", dataType: "string", email: true, validation: { max: 200 } },
    occupation: { name: "Occupation", dataType: "string", validation: { max: 200 } },
    interests: { name: "Service interests and talents", dataType: "string", validation: { max: 1000 } },
    rank: { name: "Deacon rank", dataType: "string", enumValues: rankEnum },
    status: {
        name: "Membership",
        description: "Changes are added to the status history when the family is saved.",
        dataType: "string",
        enumValues: statusEnum
    },
    reposeDate: dayProperty("Date of repose"),
    parish: { name: "Sundays at", dataType: "string", enumValues: parishEnum },
    statusHistory: {
        name: "Status history",
        dataType: "array",
        readOnly: true,
        of: {
            dataType: "map",
            properties: {
                status: { name: "Status", dataType: "string", enumValues: statusEnum },
                date: { name: "Date", dataType: "string" }
            }
        }
    },
    uid: {
        name: "Member account",
        description: "The person's website sign-in, once linked.",
        dataType: "string",
        readOnly: true
    }
} as const;

/**
 * Before a family is saved: give new people an id, and record status changes
 * in each person's status history, as the old app's person form did.
 */
async function onFamilyPreSave({ values, previousValues, context, path, entityId }: EntityOnPreSaveProps<HouseholdDoc>) {
    // The family as it is now, in case a member changed it on the website
    // (linked, edited themselves, added a child) while this form was open.
    const stored = entityId
        ? (await context.dataSource.fetchEntity<HouseholdDoc>({ path, entityId }))?.values?.people
        : undefined;
    const saved = prepareFamilySave(values.people, previousValues?.people, isoDay(), uid, stored);
    return { ...values, ...saved, updatedBy: emailOf(context.authController.user) || null };
}

type VisitDoc = Omit<Visit, "id">;

/**
 * Pastoral visits, under each family: households/{id}/visits. Clergy and
 * admins only. The rules require `loggedBy` to be the writer's own email when
 * a visit is created, and never to change afterwards.
 */
const visitsCollection = () => buildCollection<VisitDoc>({
    id: "visits",
    path: "visits",
    name: "Pastoral visits",
    singularName: "Visit",
    description: "Private to clergy and admins. Never shown to servants.",
    icon: "Home",
    initialSort: ["date", "desc"],
    callbacks: {
        onPreSave({ values, status, context }) {
            if (status === "existing") {
                // Leave the stored author as it is: FireCMS merges, so a missing key is kept.
                const { loggedBy: _kept, ...rest } = values;
                return rest;
            }
            // New visits and copies are logged by whoever saves them.
            return { ...values, loggedBy: emailOf(context.authController.user) };
        }
    },
    properties: {
        date: {
            ...dayProperty("Date"),
            defaultValue: isoDay(),
            validation: { required: true, matches: DAY_PATTERN, matchesMessage: "Use a full date" }
        },
        type: {
            name: "Type",
            dataType: "string",
            enumValues: Object.fromEntries(VISIT_TYPES.map(t => [t, t])),
            defaultValue: "Home visit",
            validation: { required: true }
        },
        personId: {
            name: "Person",
            description: "Who the visit was with, if it was one person.",
            dataType: "string",
            Field: PersonField
        },
        notes: { name: "Notes", dataType: "string", multiline: true, validation: { max: 5000 } },
        followUp: { name: "Needs a follow-up", dataType: "boolean" },
        followUpDate: dayProperty("Follow up by"),
        done: { name: "Follow-up done", dataType: "boolean" },
        loggedBy: {
            name: "Logged by",
            description: "Set automatically to whoever logs the visit.",
            dataType: "string",
            readOnly: true
        }
    }
});

function familiesCollection(role: Role): EntityCollection {
    const clergy = role === "admin" || role === "clergy";
    return buildCollection<HouseholdDoc>({
        id: "households",
        path: COLLECTIONS.households,
        name: "Families",
        singularName: "Family",
        description: "Every household in the parish directory and the people in it. Archive a family instead of deleting it.",
        icon: "FamilyRestroom",
        group: "Directory",
        // Only clergy and admins may delete; the rules refuse servants anyway.
        permissions: { read: true, create: true, edit: true, delete: clergy },
        callbacks: { onPreSave: onFamilyPreSave },
        // Servants never get the pastoral parts, so the CMS never asks for them.
        subcollections: clergy ? [visitsCollection() as EntityCollection] : undefined,
        entityViews: clergy ? [levelsView, accountsView] : undefined,
        // Cards, page titles and links show the family name, not the address.
        titleProperty: "familyName",
        // Search finds a family by anyone's name in it (see familySearch.ts).
        textSearchEnabled: true,
        defaultViewMode: smallScreenViewMode(),
        // Compact rows; click a row to open the family. No editing inside cells, so a stray
        // click can't archive a family or change a name.
        defaultSize: "xs",
        inlineEditing: false,
        hideIdFromCollection: true,
        propertiesOrder: ["familyName", "members", "address", "phone", "email", "people", "archived", "unlisted",
            "street", "city", "state", "zip", "lat", "lng", "geoPrecision", "createdAt", "updatedAt", "updatedBy"],
        additionalFields: [
            {
                key: "members",
                name: "Members",
                width: 280,
                dependencies: ["people"],
                value: ({ entity }) => familySummary(entity.values).members
            },
            {
                key: "phone",
                name: "Phone",
                width: 150,
                dependencies: ["people"],
                value: ({ entity }) => familySummary(entity.values).phone
            },
            {
                key: "email",
                name: "Email",
                width: 230,
                dependencies: ["people"],
                value: ({ entity }) => familySummary(entity.values).email
            },
            {
                key: "address",
                name: "Address",
                width: 320,
                dependencies: ["street", "city", "state", "zip"],
                value: ({ entity }) => entity.values.unlisted ? "Address withheld" : addressLine(entity.values)
            }
        ],
        properties: {
            // Saved from the people on every write, for titles, cards and links.
            familyName: {
                name: "Family",
                description: "The head of household's last name. Set automatically.",
                dataType: "string",
                readOnly: true,
                columnWidth: 200
            },
            street: { name: "Street", dataType: "string", hideFromCollection: true, validation: { max: 300 } },
            city: { name: "City", dataType: "string", hideFromCollection: true, validation: { max: 100 } },
            state: { name: "State", dataType: "string", hideFromCollection: true, validation: { max: 50 } },
            zip: { name: "ZIP", dataType: "string", hideFromCollection: true, validation: { max: 20 } },
            lat: { name: "Latitude", description: "Map pin. Leave blank if unknown.", dataType: "number", hideFromCollection: true },
            lng: { name: "Longitude", dataType: "number", hideFromCollection: true },
            geoPrecision: {
                name: "Pin precision",
                description: "\"zip\" means the pin was placed at the ZIP code, not the street address.",
                dataType: "string",
                hideFromCollection: true,
                validation: { max: 20 }
            },
            people: {
                name: "People",
                dataType: "array",
                // The grid shows Members, Phone and Email instead; the full list is in the form.
                hideFromCollection: true,
                validation: { max: 60 },
                of: {
                    dataType: "map",
                    previewProperties: ["first", "last", "relation", "status"],
                    properties: personProperties
                }
            },
            archived: { name: "Archived", description: "Hidden from lists, kept for the record.", dataType: "boolean", columnWidth: 140 },
            unlisted: { name: "Unlisted", description: "Leave the street address out of printed and exported lists.", dataType: "boolean", columnWidth: 140 },
            createdAt: { name: "Created", dataType: "date", autoValue: "on_create", readOnly: true, hideFromCollection: true },
            updatedAt: { name: "Updated", dataType: "date", autoValue: "on_update", readOnly: true, hideFromCollection: true },
            updatedBy: { name: "Updated by", dataType: "string", readOnly: true, hideFromCollection: true }
        }
    }) as EntityCollection;
}

/**
 * Shared follow-ups (directoryTasks), for clergy and admins. Who added a task
 * and when, and who finished it and when, are filled in on save, as the old
 * app's Follow-ups panel did.
 */
const tasksCollection = buildCollection<Omit<Task, "id">>({
    id: "directoryTasks",
    path: COLLECTIONS.tasks,
    name: "Follow-ups",
    singularName: "Follow-up",
    description: "Things to remember to do, optionally for one family. Private to clergy and admins.",
    icon: "Checklist",
    group: "Directory",
    callbacks: {
        onPreSave({ values, previousValues, status, context }) {
            const me = emailOf(context.authController.user);
            const next = { ...values };
            if (status !== "existing") {
                next.createdAt = isoDay();
                next.by = me;
            }
            const wasDone = status === "existing" && Boolean(previousValues?.done);
            if (next.done && !wasDone) {
                next.doneAt = isoDay();
                next.doneBy = me;
            } else if (!next.done && wasDone) {
                next.doneAt = "";
                next.doneBy = "";
            }
            return next;
        }
    },
    properties: {
        text: { name: "What needs to be done", dataType: "string", multiline: true, validation: { required: true, max: 500 } },
        hid: {
            name: "Family",
            description: "Optional.",
            dataType: "string",
            Field: FamilyField,
            Preview: FamilyPreview
        },
        due: dayProperty("Due"),
        done: { name: "Done", dataType: "boolean" },
        doneAt: { name: "Done on", dataType: "string", readOnly: true },
        doneBy: { name: "Done by", dataType: "string", readOnly: true },
        createdAt: { name: "Added on", dataType: "string", readOnly: true },
        by: { name: "Added by", dataType: "string", readOnly: true }
    }
});

/** Families, people and tasks, for the given role. */
export function familiesCollections(role: Role): EntityCollection[] {
    const clergy = role === "admin" || role === "clergy";
    return [familiesCollection(role), ...(clergy ? [tasksCollection as EntityCollection] : [])];
}
