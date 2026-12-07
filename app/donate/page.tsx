import { PageHeader } from "@/components/SectionHeader";
import { getSiteSettings } from "@/lib/settings";
import { getSiteText } from "@/lib/theme";

export const metadata = { title: "Donate – St. Mary's Coptic Orthodox Church" };

const buttonClass =
  "inline-flex h-12 items-center justify-center rounded-lg bg-accent px-6 text-[0.9375rem] font-medium text-white transition-colors hover:bg-accent-hover";

// The donation form is hosted by Zeffy, so payments never pass through this
// site. /donate (and the old site's /Donate) lands here.
//
// On larger screens the form is embedded. On phones it isn't: Zeffy hides
// Apple Pay and Google Pay inside embeds, and a scrolling frame inside a
// scrolling page is awkward to use on a small screen, so phones get a button
// to Zeffy's own page for the same form instead.
//
// The form address is set in the CMS (Site Settings). Editors may paste either
// Zeffy address for a form: the embed one (zeffy.com/embed/donation-form/x) or
// the page one (zeffy.com/donation-form/x). Both are worked out from either.
function zeffyUrls(url: string | null | undefined) {
  const m = url?.trim().match(/^https:\/\/www\.zeffy\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?(?:embed\/)?((?:donation-form|ticketing)\/[\w-]+)\/?$/);
  if (!m) return null;
  return { embedUrl: `https://www.zeffy.com/embed/${m[1]}`, pageUrl: `https://www.zeffy.com/${m[1]}` };
}

export default async function DonatePage() {
  const [{ zeffyFormUrl, donateUrl }, text] = await Promise.all([getSiteSettings(), getSiteText()]);
  const zeffy = zeffyUrls(zeffyFormUrl);

  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <PageHeader title="Donate" subtitle={text.donateSubtitle} />

      {zeffy ? (
        <>
          <div className="md:hidden">
            <p className="mb-6 text-[0.9375rem] leading-7 text-ink-2">
              Give once or monthly through Zeffy, our secure donation platform. You can pay with Apple Pay, Google Pay or
              a card.
            </p>
            <a href={zeffy.pageUrl} className={`${buttonClass} w-full`}>
              Continue to donate
            </a>
          </div>

          <div className="hidden md:block">
            <iframe
              title="Donation form powered by Zeffy"
              src={zeffy.embedUrl}
              loading="lazy"
              className="block h-[760px] w-full rounded-lg border-0"
              allow="payment"
            />
            <p className="mt-4 text-sm text-ink-2">
              To pay with Apple Pay or Google Pay,{" "}
              <a href={zeffy.pageUrl} className="font-medium text-accent hover:text-accent-hover">
                open the form on Zeffy
              </a>
              .
            </p>
          </div>
        </>
      ) : (
        donateUrl && (
          <a href={donateUrl} target="_blank" rel="noopener noreferrer" className={buttonClass}>
            Donate online
          </a>
        )
      )}
    </div>
  );
}
