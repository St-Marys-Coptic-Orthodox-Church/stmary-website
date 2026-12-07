import type { FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage } from "firebase/storage";

/**
 * For local development only: `VITE_USE_EMULATORS=true npm run dev` points the
 * CMS at the Firebase emulators (auth 9099, firestore 8080, storage 9199)
 * instead of the live project. Never set in production builds.
 */
const connected = new WeakSet<FirebaseApp>();

export function useEmulatorsIfAsked(app: FirebaseApp | undefined) {
    if (!app || connected.has(app)) return;
    if (!import.meta.env.DEV || import.meta.env.VITE_USE_EMULATORS !== "true") return;
    connected.add(app);
    connectAuthEmulator(getAuth(app), "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(getFirestore(app), "127.0.0.1", 8080);
    connectStorageEmulator(getStorage(app), "127.0.0.1", 9199);
    console.info("CMS is using the local Firebase emulators");
}
