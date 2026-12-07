import React from "react";
import type { EntityAction, EntityActionClickProps, EntityCallbacks } from "@firecms/core";
import { PublishIcon, VisibilityIcon } from "@firecms/ui";
import { refreshSite, SITE_URL } from "./publish";

// Theme and Site Text each have two documents: "draft", which editors change,
// and "site", the live version visitors see. Saving the draft changes nothing
// on the public site. "Preview" shows the draft on the website (admins only);
// "Publish" copies the draft to live and refreshes the site.

function savedFirst(props: EntityActionClickProps<any>) {
    if (props.formContext?.formex?.dirty) {
        props.context.snackbarController.open({ type: "warning", message: "Save the draft first, then try again." });
        return false;
    }
    return true;
}

const isDraft = ({ entity }: EntityActionClickProps<any>) => entity?.id === "draft";

export const previewAction: EntityAction = {
    key: "preview-draft",
    name: "Preview on website",
    icon: <VisibilityIcon size="small" />,
    includeInForm: true,
    isEnabled: isDraft,
    async onClick(props) {
        if (!savedFirst(props)) return;
        const token = await props.context.authController.getAuthToken();
        // A form POST in a new tab, so the token isn't put in a URL.
        const form = document.createElement("form");
        form.method = "POST";
        form.action = `${SITE_URL}/api/preview`;
        form.target = "_blank";
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = "token";
        input.value = token;
        form.appendChild(input);
        document.body.appendChild(form);
        form.submit();
        form.remove();
    }
};

export const publishAction: EntityAction = {
    key: "publish-draft",
    name: "Publish to live site",
    icon: <PublishIcon size="small" />,
    includeInForm: true,
    isEnabled: isDraft,
    async onClick(props) {
        if (!savedFirst(props)) return;
        const { entity, context, collection } = props;
        if (!entity || !collection) return;
        if (!window.confirm(`Publish this draft? Visitors will see the new ${collection.name} within a minute.`)) return;
        try {
            await context.dataSource.saveEntity({
                path: collection.path,
                entityId: "site",
                values: entity.values,
                status: "existing"
            });
            await refreshSite(collection.path, context);
            context.snackbarController.open({ type: "success", message: `${collection.name} published.` });
        } catch (e) {
            console.error("Publish failed", e);
            context.snackbarController.open({ type: "error", message: `Couldn't publish: ${String(e)}` });
        }
    }
};

// Draft saves don't touch the live site, so they don't trigger a refresh.
export const draftCallbacks: EntityCallbacks = {};

// The live "site" document is read-only in the CMS; it changes only by publishing.
export const draftPermissions = ({ entity }: { entity?: { id: string } | null }) => ({
    read: true,
    edit: entity?.id !== "site",
    create: true,
    delete: false
});
