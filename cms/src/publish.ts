import type { EntityCallbacks, FireCMSContext } from "@firecms/core";

// The public website. After a save or delete, the CMS asks it to refresh that
// collection so the change shows right away. This is App Hosting's own address,
// which keeps working whatever custom domain (www.stmaryofchicago.org) is in front.
export const SITE_URL = "https://stmary-website--stmary-website.us-east4.hosted.app";

export async function refreshSite(collection: string, context: FireCMSContext) {
    try {
        const token = await context.authController.getAuthToken();
        const res = await fetch(`${SITE_URL}/api/revalidate`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ collection })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
        console.warn("Website refresh failed", e);
        context.snackbarController.open({
            type: "warning",
            message: "Saved. The website couldn't be refreshed right now, so this change will show there within a day."
        });
    }
}

// Added to every collection the website shows.
export const publishCallbacks: EntityCallbacks = {
    onSaveSuccess: ({ path, context }) => refreshSite(path, context),
    onDelete: ({ path, context }) => {
        void refreshSite(path, context);
    }
};
