import { buildCollection } from "@firecms/core";
import { roleLabels } from "../roles";

/**
 * Who may sign in to the CMS, and what they may do there. The document ID is
 * the person's Google email, all lowercase. Firestore rules check this
 * collection, including the role, for every read and write.
 */
export const adminsCollection = buildCollection({
    id: "admins",
    path: "admins",
    name: "Admins",
    singularName: "Admin",
    description: "People allowed to sign in, and their role. The ID must be their Google email in lowercase.",
    icon: "AdminPanelSettings",
    group: "Site",
    customId: true,
    properties: {
        name: { name: "Name", dataType: "string", validation: { max: 200 } },
        role: {
            name: "Role",
            description: "Admin: website, directory and this list. Clergy: the whole parish directory, including visits and engagement levels. Servant: families and contact details only. Older entries with no role count as Admin.",
            dataType: "string",
            enumValues: roleLabels,
            validation: { required: true }
        },
        note: { name: "Note", dataType: "string", validation: { max: 500 } },
        addedAt: { name: "Added", dataType: "date", autoValue: "on_create", readOnly: true }
    }
});
