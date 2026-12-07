import { redirect } from "next/navigation";
import { PageHeader } from "@/components/SectionHeader";
import FamilyView from "@/components/members/FamilyView";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { requireMember } from "@/lib/members/session";
import { getFamily, listJoinRequests } from "@/lib/members/store";

export const metadata = { title: "My family – St. Mary's Coptic Orthodox Church" };

export default async function FamilyPage() {
  const member = await requireMember("/family");
  const db = memberDb();
  const family = await getFamily(db, member.uid);
  if (!family) redirect("/onboarding");
  const requests = family.canManage ? await listJoinRequests(db, member) : [];
  return (
    <>
      <PageHeader title="My family" subtitle={`Signed in as ${member.email}`} />
      <FamilyView initialFamily={family} initialRequests={requests} />
    </>
  );
}
