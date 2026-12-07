"use client";

import { getApps, initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  signOut,
  type Auth,
  type User,
} from "firebase/auth";
import { firebaseConfig } from "@/lib/firebaseConfig";
import type { SignInStatus } from "./paths";

export { afterSignIn, safeNext } from "./paths";

// Firebase Auth in the browser, used only to sign in. Once the server has
// swapped the ID token for a session cookie, the browser signs out of Firebase
// again: the cookie is the sign-in from then on, and nothing is kept in
// browser storage.
//
// For local runs against the emulators, set NEXT_PUBLIC_MEMBER_PROJECT_ID to
// the emulator's demo project and NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST to
// its address (see README, Member sign-in).

const APP_NAME = "members";
const emulatorHost = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;
const projectId = process.env.NEXT_PUBLIC_MEMBER_PROJECT_ID;

let auth: Auth | null = null;

export async function memberAuth(): Promise<Auth> {
  if (auth) return auth;
  const app =
    getApps().find((a) => a.name === APP_NAME) ??
    initializeApp(projectId ? { ...firebaseConfig, projectId } : firebaseConfig, APP_NAME);
  const a = getAuth(app);
  if (emulatorHost) connectAuthEmulator(a, `http://${emulatorHost}`, { disableWarnings: true });
  await setPersistence(a, inMemoryPersistence);
  auth = a;
  return a;
}

/** Hands a fresh Firebase sign-in to the server, which starts the session. */
export async function startSession(user: User): Promise<SignInStatus> {
  const idToken = await user.getIdToken(true);
  const res = await fetch("/api/member/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  await signOut(await memberAuth()).catch(() => {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Sign-in failed. Please try again.");
  return data.status as SignInStatus;
}

export async function api<T = Record<string, unknown>>(path: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data as T;
}
