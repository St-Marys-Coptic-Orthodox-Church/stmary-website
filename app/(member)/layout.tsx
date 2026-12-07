import type { Metadata } from "next";

// Member pages (sign-in, family, onboarding, invites). Each is about one
// signed-in person, so none may be cached: this overrides the root layout's
// daily revalidate and renders them on every request. The pages also read the
// session cookie, which on its own makes them dynamic.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  // Invite links carry their token in the address; don't pass it on to other sites.
  referrer: "no-referrer",
};

export default function MemberLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-3xl px-6 py-16">{children}</div>;
}
