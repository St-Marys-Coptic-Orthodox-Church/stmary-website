import type { EntityCallbacks, FireCMSContext } from "@firecms/core";

// The public website. After a save or delete, the CMS asks it to refresh that
// collection so the change shows right away. This is App Hosting's own address,
// which keeps working whatever custom domain (www.stmaryofchicago.org) is in front.
export const SITE_URL = "https://stmary-website--stmary-website.us-east4.hosted.app";

/** The local website `siteUrlFor` uses with the emulators when VITE_SITE_URL isn't set. */
export const LOCAL_SITE_URL = "http://localhost:3000";

type SiteEnv = { DEV?: boolean; VITE_USE_EMULATORS?: string; VITE_SITE_URL?: string };

/**
 * The website the CMS calls for member data. Against the emulators (dev
 * server with VITE_USE_EMULATORS=true) that's a local `next dev`, set with
 * VITE_SITE_URL, since the live site can't verify an emulator's sign-in. A
 * production build always calls the live site.
 */
export function siteUrlFor(env: SiteEnv): string {
    if (!env.DEV || env.VITE_USE_EMULATORS !== "true") return SITE_URL;
    return (env.VITE_SITE_URL?.trim() || LOCAL_SITE_URL).replace(/\/+$/, "");
}

export const siteUrl = () => siteUrlFor(import.meta.env);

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
