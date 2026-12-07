import { redirect } from "next/navigation";
import { PageHeader } from "@/components/SectionHeader";
import Onboarding, { NameMatchSent, RequestSent } from "@/components/members/Onboarding";
import SignOutButton from "@/components/members/SignOutButton";
import { Notice } from "@/components/members/ui";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { requireMember } from "@/lib/members/session";
import { findLink, onboardingState } from "@/lib/members/store";

export const metadata = { title: "Join the parish directory – St. Mary's Coptic Orthodox Church" };

export default async function OnboardingPage() {
  const member = await requireMember("/onboarding");
  const db = memberDb();
  if (await findLink(db, member.uid)) redirect("/family");
  const state = await onboardingState(db, member.uid);

  return (
    <>
      <PageHeader title="Your family" subtitle={`Signed in as ${member.email}`} />
      <div className="space-y-8">
        {state.pendingNameMatch && <NameMatchSent />}
        {state.pendingIntake ? (
          <Notice>
            Thank you. Your family&apos;s details are with the clergy, who will add you to the directory. Once they do,
            sign in again to see your family here.
          </Notice>
        ) : state.pendingTransfer ? (
          <Notice>
            Your request was sent to your family&apos;s account holder. Once they approve it, you&apos;ll see your family
            here. If you have questions, contact the church office.
          </Notice>
        ) : (
          <>
            {state.pendingRequest && <RequestSent />}
            <Onboarding email={member.email} requestSent={state.pendingRequest} />
          </>
        )}
        <SignOutButton />
      </div>
    </>
  );
}
