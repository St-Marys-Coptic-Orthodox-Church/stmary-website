import type { FirebaseApp } from "firebase/app";
import { doc, getDoc, getFirestore } from "firebase/firestore";

/**
 * What a person on the admins list may do. Firestore rules enforce the same
 * thing; the CMS only hides what a role can't use.
 *
 * - admin: everything, including website content and the admin list
 * - clergy: the whole parish directory, including engagement levels and visits
 * - servant: families, contact details and Data Health lists
 */
export type Role = "admin" | "clergy" | "servant";

export const roleLabels: Record<Role, string> = {
    admin: "Admin: website, directory and admins",
    clergy: "Clergy: the whole directory",
    servant: "Servant: families and contact details only"
};

/**
 * The signed-in person's role, or null if they aren't on the list. An admin doc
 * with no role predates roles and counts as admin.
 */
export async function fetchRole(firebaseApp: FirebaseApp, email: string | null | undefined): Promise<Role | null> {
    const id = email?.toLowerCase();
    if (!id) return null;
    const snapshot = await getDoc(doc(getFirestore(firebaseApp), "admins", id));
    if (!snapshot.exists()) return null;
    const role = snapshot.get("role");
    return role === "clergy" || role === "servant" ? role : "admin";
}

export const canEditWebsite = (role: Role | null) => role === "admin";
export const canSeePastoral = (role: Role | null) => role === "admin" || role === "clergy";
export const canSeeDirectory = (role: Role | null) => role !== null;
