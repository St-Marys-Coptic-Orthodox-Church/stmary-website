// Where member pages send people. Plain functions, usable on the server and in the browser.

export type SignInStatus = "member" | "linked" | "onboarding";

/** Only same-site paths, so a crafted link can't send people elsewhere after sign-in. */
export function safeNext(next: string | null | undefined, fallback = "/family"): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}

/** Where to go after signing in: invites keep their link; otherwise family or onboarding. */
export function afterSignIn(status: SignInStatus, next: string | null | undefined): string {
  const target = safeNext(next, "");
  if (target.startsWith("/join/")) return target;
  if (status === "onboarding") return "/onboarding";
  return target || "/family";
}
