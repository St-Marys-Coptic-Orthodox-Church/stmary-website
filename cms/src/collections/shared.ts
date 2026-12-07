import { buildProperty } from "@firecms/core";

export const languageEnum = {
    English: "English",
    Arabic: "Arabic"
};

/**
 * An image uploaded to Firebase Storage. The download URL is stored in
 * Firestore so the website can use it directly.
 * Uploads need the Firebase project on the Blaze plan (Storage).
 */
export function imageProperty(name: string, folder: string) {
    return buildProperty({
        name,
        dataType: "string",
        storage: {
            storagePath: `images/${folder}`,
            acceptedFiles: ["image/jpeg", "image/png", "image/webp", "image/gif"],
            maxSize: 10 * 1024 * 1024,
            storeUrl: true
        }
    });
}

export function urlProperty(name: string, description?: string) {
    return buildProperty({
        name,
        description,
        dataType: "string",
        url: true,
        validation: { max: 2000 }
    });
}
