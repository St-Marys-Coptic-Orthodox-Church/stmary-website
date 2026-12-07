import { redirect } from "next/navigation";
import { PageHeader } from "@/components/SectionHeader";
import SignIn from "@/components/members/SignIn";
import { safeNext } from "@/lib/members/paths";
import { currentMember } from "@/lib/members/session";

export const metadata = { title: "Sign in – St. Mary's Coptic Orthodox Church" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await currentMember()) redirect(next);
  return (
    <>
      <PageHeader title="Sign in" subtitle="For members of St. Mary's: your family's details in the parish directory." />
      <SignIn next={next} />
    </>
  );
}
