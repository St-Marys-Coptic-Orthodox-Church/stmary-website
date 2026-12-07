"use client";

import { linkButton } from "./ui";

export default function SignOutButton() {
  return (
    <button
      type="button"
      className={linkButton}
      onClick={async () => {
        await fetch("/api/member/session", { method: "DELETE" }).catch(() => {});
        window.location.assign("/");
      }}
    >
      Sign out
    </button>
  );
}
