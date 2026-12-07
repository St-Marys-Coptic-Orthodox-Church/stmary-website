import { PageHeader } from "@/components/SectionHeader";
import FinishEmailSignIn from "@/components/members/FinishEmailSignIn";
import { safeNext } from "@/lib/members/paths";

export const metadata = { title: "Sign in – St. Mary's Coptic Orthodox Church" };

export default async function FinishSignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  return (
    <>
      <PageHeader title="Sign in" />
      <FinishEmailSignIn next={next} />
    </>
  );
}
