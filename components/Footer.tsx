import Link from "next/link";
import CopticCross from "@/components/CopticCross";
import type { SiteSettings } from "@/lib/settings";

type FooterLink = { label: string; href: string; external?: boolean };

function LinkList({ title, links }: { title: string; links: FooterLink[] }) {
  return (
    <div>
      <h3 className="mb-3 text-sm font-medium text-ink">{title}</h3>
      <ul className="space-y-2">
        {links.map((link) => (
          <li key={link.label}>
            <Link
              href={link.href}
              target={link.external ? "_blank" : undefined}
              rel={link.external ? "noopener noreferrer" : undefined}
              className="text-sm text-ink-2 transition-colors hover:text-ink"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Footer({ settings }: { settings: SiteSettings }) {
  const { address, phone, email } = settings;

  return (
    <footer className="mt-24 border-t border-hairline bg-raised">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
          <div>
            <div className="flex items-center gap-3 text-ink">
              <CopticCross className="size-6 text-accent" />
              <span className="text-[0.9375rem] leading-tight font-medium">
                St. Mary&apos;s
                <span className="block text-[0.8125rem] font-normal text-ink-2">Coptic Orthodox Church</span>
              </span>
            </div>
            <address className="mt-6 space-y-1 text-sm text-ink-2 not-italic">
              {address && <p>{address}</p>}
              {phone && (
                <p>
                  <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="transition-colors hover:text-ink">
                    {phone}
                  </a>
                </p>
              )}
              {email && (
                <p>
                  <a href={`mailto:${email}`} className="transition-colors hover:text-ink">
                    {email}
                  </a>
                </p>
              )}
            </address>
          </div>

          <LinkList
            title="Services"
            links={[
              { label: "This week's announcements", href: settings.announcementsUrl ?? "#", external: true },
              { label: "Sermons", href: "/sermons" },
              { label: "Weekly articles", href: "/articles" },
              { label: "Events", href: "/events" },
              { label: "Virtual meetings", href: settings.virtualMeetingsUrl ?? "#", external: true },
              { label: "Sunday School", href: settings.sundaySchoolUrl ?? "#", external: true },
            ]}
          />
          <LinkList
            title="About"
            links={[
              { label: "About our church", href: "/about-us" },
              { label: "Clergy", href: "/staff" },
              { label: "Gallery", href: "/gallery" },
              { label: "Contact", href: "/contact" },
            ]}
          />
          <LinkList
            title="Requests"
            links={[
              { label: "Prayer request", href: settings.prayerRequestUrl ?? "#", external: true },
              { label: "Commemoration of the departed", href: settings.commemorationUrl ?? "#", external: true },
              { label: "Priest visitation", href: settings.priestVisitationUrl ?? "#", external: true },
              { label: "Venue request", href: settings.venueRequestUrl ?? "#", external: true },
            ]}
          />
        </div>

        <div className="mt-12 flex flex-col justify-between gap-2 border-t border-hairline pt-6 text-xs text-ink-3 sm:flex-row">
          <p>© {new Date().getFullYear()} St. Mary&apos;s Coptic Orthodox Church</p>
          <p>Coptic Orthodox Diocese of the Southern United States</p>
        </div>
      </div>
    </footer>
  );
}
