import type { EntityCallbacks, FireCMSContext } from "@firecms/core";
import { publishCallbacks } from "./publish";

// Deletes Storage files that an entry no longer uses: all of its files when the
// entry is deleted, and any file removed or replaced when it's saved. Only files
// in this project's bucket under images/ (CMS uploads) or archive/ (old-site
// media) are touched, and each file belongs to a single entry.
//
// Not used for Theme and Site Text: their Draft and Live entries can share the
// same image, so removing it from one must not delete it.

const BUCKET = "stmary-website.firebasestorage.app";
const PREFIX = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/`;

function storagePath(url: string): string | null {
    if (!url.startsWith(PREFIX)) return null;
    const path = decodeURIComponent(url.slice(PREFIX.length).split("?")[0]);
    return path.startsWith("images/") || path.startsWith("archive/") ? path : null;
}

// Every Storage path found anywhere in a value (strings, lists, nested maps).
function collectPaths(value: unknown, into = new Set<string>()): Set<string> {
    if (typeof value === "string") {
        const path = storagePath(value);
        if (path) into.add(path);
    } else if (Array.isArray(value)) {
        value.forEach((v) => collectPaths(v, into));
    } else if (value && typeof value === "object") {
        Object.values(value).forEach((v) => collectPaths(v, into));
    }
    return into;
}

async function deleteFiles(paths: Iterable<string>, context: FireCMSContext) {
    for (const path of paths) {
        try {
            await context.storageSource.deleteFile(path);
        } catch (e) {
            // Already gone or not permitted: nothing for the editor to do.
            console.warn(`Could not delete ${path}`, e);
        }
    }
}

export const storageCleanupCallbacks: EntityCallbacks = {
    onSaveSuccess: async ({ previousValues, values, context }) => {
        if (!previousValues) return;
        const kept = collectPaths(values);
        const removed = [...collectPaths(previousValues)].filter((p) => !kept.has(p));
        await deleteFiles(removed, context);
    },
    onDelete: ({ entity, context }) => {
        void deleteFiles(collectPaths(entity.values), context);
    }
};

// Callbacks for content collections: refresh the website and clean up files.
export const contentCallbacks: EntityCallbacks = {
    onSaveSuccess: async (props) => {
        await storageCleanupCallbacks.onSaveSuccess?.(props);
        await publishCallbacks.onSaveSuccess?.(props);
    },
    onDelete: (props) => {
        storageCleanupCallbacks.onDelete?.(props);
        publishCallbacks.onDelete?.(props);
    }
};
