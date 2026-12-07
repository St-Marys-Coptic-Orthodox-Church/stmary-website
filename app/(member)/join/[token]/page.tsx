import Link from "next/link";
import { PageHeader } from "@/components/SectionHeader";
import JoinInvite from "@/components/members/JoinInvite";
import { linkButton, Notice } from "@/components/members/ui";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { requireMember } from "@/lib/members/session";
import { findLink, previewInvite } from "@/lib/members/store";

export const metadata = { title: "Join your family – St. Mary's Coptic Orthodox Church" };

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const member = await requireMember(`/join/${token}`);
  const db = memberDb();

  if (await findLink(db, member.uid)) {
    return (
      <>
        <PageHeader title="Join your family" />
        <Notice>
          You&apos;re already linked to a family.{" "}
          <Link href="/family" className={linkButton}>
            Go to my family
          </Link>
        </Notice>
      </>
    );
  }

  const invite = await previewInvite(db, token);
  if (!invite) {
    return (
      <>
        <PageHeader title="Join your family" />
        <Notice tone="error">
          This invite link has expired or was already used. Ask the person who sent it for a new one.
        </Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={invite.familyName ? `Join the ${invite.familyName} family` : "Join your family"}
        subtitle={`Signed in as ${member.email}`}
      />
      <JoinInvite token={token} people={invite.people} />
    </>
  );
}
