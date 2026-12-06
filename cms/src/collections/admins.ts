import { buildCollection } from "@firecms/core";

/**
 * Who may sign in to the CMS. The document ID is the person's Google email,
 * all lowercase. Firestore rules check this collection for every write.
 */
export const adminsCollection = buildCollection({
    id: "admins",
    path: "admins",
    name: "Admins",
    singularName: "Admin",
    description: "People allowed to sign in and edit. The ID must be their Google email in lowercase.",
    icon: "AdminPanelSettings",
    group: "Site",
    customId: true,
    properties: {
        name: { name: "Name", dataType: "string", validation: { max: 200 } },
        note: { name: "Note", dataType: "string", validation: { max: 500 } },
        addedAt: { name: "Added", dataType: "date", autoValue: "on_create", readOnly: true }
    }
});
