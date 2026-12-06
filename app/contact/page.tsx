import { PageHeader } from "@/components/SectionHeader";
import { getSiteText } from "@/lib/theme";
import { getSiteSettings } from "@/lib/settings";

export const metadata = { title: "Contact – St. Mary's Coptic Orthodox Church" };

export default async function ContactPage() {
  const text = await getSiteText();
  const s = await getSiteSettings();
  const mapQuery = encodeURIComponent(s.address ?? "2100 West Frontage Road, Palatine, IL 60067");

  const requests = [
    { label: "Ask a question", href: s.askQuestionUrl },
    { label: "Prayer request", href: s.prayerRequestUrl },
    { label: "Priest visitation", href: s.priestVisitationUrl },
    { label: "Commemoration of the departed", href: s.commemorationUrl },
    { label: "Venue request", href: s.venueRequestUrl },
    { label: "Have a suggestion", href: s.suggestionUrl },
  ].filter((r) => r.href);

  return (
    <div className="mx-auto max-w-6xl px-6 py-16">
      <PageHeader title="Contact" subtitle={text.contactSubtitle} />

      <div className="grid gap-12 md:grid-cols-[1fr_1.2fr]">
        <div className="space-y-10">
          <dl className="space-y-6">
            {s.address && (
              <div>
                <dt className="text-sm text-ink-3">Address</dt>
                <dd className="mt-1 text-[1rem] text-ink">
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-accent"
                  >
                    {s.address}
                  </a>
                </dd>
              </div>
            )}
            {s.phone && (
              <div>
                <dt className="text-sm text-ink-3">Phone</dt>
                <dd className="mt-1 text-[1rem] text-ink tabular-nums">
                  <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} className="hover:text-accent">
                    {s.phone}
                  </a>
                </dd>
              </div>
            )}
            {s.email && (
              <div>
                <dt className="text-sm text-ink-3">Email</dt>
                <dd className="mt-1 text-[1rem] text-ink">
                  <a href={`mailto:${s.email}`} className="hover:text-accent">
                    {s.email}
                  </a>
                </dd>
              </div>
            )}
          </dl>

          {requests.length > 0 && (
            <div>
              <h2 className="mb-3 text-sm text-ink-3">Requests</h2>
              <ul className="space-y-2">
                {requests.map((r) => (
                  <li key={r.label}>
                    <a href={r.href!} target="_blank" rel="noopener noreferrer" className="text-[0.9375rem] font-medium text-accent hover:text-accent-hover">
                      {r.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="aspect-[4/3] overflow-hidden rounded-xl border border-hairline bg-raised">
          <iframe
            title="Map to St. Mary's Coptic Orthodox Church"
            src={`https://www.google.com/maps?q=${mapQuery}&output=embed`}
            className="h-full w-full"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      </div>
    </div>
  );
}
