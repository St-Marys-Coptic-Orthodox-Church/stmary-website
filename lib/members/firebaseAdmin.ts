import "server-only";
import { getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

// firebase-admin for member sign-in. On Firebase App Hosting it uses the
// backend's service account (Application Default Credentials); nothing to
// configure. Started on first use, so `next build` never touches it.
//
// Anywhere else it insists on the Firebase emulators, so a local run can't
// read or write the real directory by accident, even on a machine that has
// Google credentials.

const APP_NAME = "members";

export function memberProjectId(): string {
  return (
    process.env.NEXT_PUBLIC_MEMBER_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    "stmary-website"
  );
}

function app(): App {
  const existing = getApps().find((a) => a.name === APP_NAME);
  if (existing) return existing;
  // K_SERVICE is set on Cloud Run, which App Hosting runs on.
  const onAppHosting = !!process.env.K_SERVICE;
  const onEmulators = !!process.env.FIRESTORE_EMULATOR_HOST && !!process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!onAppHosting && !onEmulators) {
    throw new Error(
      "Member sign-in only runs on App Hosting or against the Firebase emulators. " +
        "Set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST (see README, Member sign-in).",
    );
  }
  return initializeApp({ projectId: memberProjectId() }, APP_NAME);
}

export function memberDb() {
  return getFirestore(app());
}

export function memberAuth() {
  return getAuth(app());
}
