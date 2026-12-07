import { getSiteSettings } from "@/lib/settings";

// /donate (and the old site's /Donate) goes to the donation page set in the
// CMS under Site Settings, so links keep working if that page ever changes.
export async function GET() {
  const { donateUrl } = await getSiteSettings();
  const target = donateUrl?.startsWith("https://") ? donateUrl : "/";
  return new Response(null, { status: 307, headers: { Location: target } });
}
