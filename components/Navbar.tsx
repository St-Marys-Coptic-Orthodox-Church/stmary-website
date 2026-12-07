"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import CopticCross from "@/components/CopticCross";
import type { SiteSettings } from "@/lib/settings";

type NavChild = { label: string; href: string; external?: boolean };
type NavGroup = { label: string; items: NavChild[] };
type NavItem =
  | { label: string; href: string }
  | { label: string; groups: NavGroup[] }
  | { label: string; children: NavChild[] };

function buildNav(s: SiteSettings): NavItem[] {
  return [
    { label: "Home", href: "/" },
    {
      label: "Services",
      groups: [
        {
          label: "Main Services",
          items: [
            { label: "This Week's Announcements", href: s.announcementsUrl ?? "#", external: true },
            { label: "Archive of Announcements", href: s.announcementsArchiveUrl ?? "#", external: true },
            { label: "Sermons", href: "/sermons" },
            { label: "Weekly Articles", href: "/articles" },
            { label: "Liturgical Services", href: "/#schedule" },
            { label: "Events", href: "/events" },
            { label: "Virtual Meetings", href: s.virtualMeetingsUrl ?? "#", external: true },
            { label: "Calendar", href: "/events" },
            { label: "Sunday School Curriculum", href: s.sundaySchoolUrl ?? "#", external: true },
          ],
        },
        {
          label: "Our Facilities",
          items: [
            { label: "Venue Request Form", href: s.venueRequestUrl ?? "#", external: true },
          ],
        },
        {
          label: "Requests",
          items: [
            { label: "Prayer Request", href: s.prayerRequestUrl ?? "#", external: true },
            { label: "Commemoration of the Departed", href: s.commemorationUrl ?? "#", external: true },
            { label: "Priest Visitation", href: s.priestVisitationUrl ?? "#", external: true },
            { label: "Ask a Question", href: s.askQuestionUrl ?? "#", external: true },
            { label: "Have a Suggestion", href: s.suggestionUrl ?? "#", external: true },
          ],
        },
      ],
    },
    {
      label: "About Us",
      children: [
        { label: "History of St. Mary's", href: "/about-us#history" },
        { label: "History of the Coptic Church", href: "/about-us#coptic-church-history" },
        { label: "Attending Church Etiquette", href: "/about-us#church-etiquette" },
        { label: "Dress Code", href: "/about-us#dress-code" },
        { label: "Clergy & Staff", href: "/staff" },
        { label: "Our Community", href: "/staff" },
      ],
    },
    { label: "Gallery", href: "/gallery" },
    { label: "Contact Us", href: "/contact" },
  ];
}

// The member link says "My family" once someone has signed in. The page is
// cached for everyone, so this reads a harmless flag cookie in the browser
// (set at sign-in, see lib/members/session.ts) rather than asking the server.
function useSignedIn() {
  return useSyncExternalStore(
    () => () => {},
    () => /(?:^|;\s*)member=1(?:;|$)/.test(document.cookie),
    () => false,
  );
}

function hasGroups(item: NavItem): item is { label: string; groups: NavGroup[] } {
  return "groups" in item;
}
function hasChildren(item: NavItem): item is { label: string; children: NavChild[] } {
  return "children" in item;
}
function hasHref(item: NavItem): item is { label: string; href: string } {
  return "href" in item;
}

export default function Navbar({ settings }: { settings: SiteSettings }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const nav = buildNav(settings);
  const signedIn = useSignedIn();
  const member = signedIn ? { label: "My family", href: "/family" } : { label: "Sign in", href: "/sign-in" };

  const chevron = (
    <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
  const external = (child: NavChild) =>
    child.external ? { target: "_blank", rel: "noopener noreferrer" } : {};

  return (
    <header className="sticky top-0 z-50 border-b border-hairline bg-paper/95 backdrop-blur-sm">
      <div className="mx-auto max-w-6xl px-6">
        <div className="flex h-16 items-center justify-between gap-6">
          <Link href="/" className="flex shrink-0 items-center gap-3 text-ink">
            <CopticCross className="size-6 text-accent" />
            <span className="text-[0.9375rem] leading-tight font-medium">
              St. Mary&apos;s
              <span className="block text-[0.8125rem] font-normal text-ink-2">Coptic Orthodox Church</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {nav.map((item) => {
              if (hasHref(item)) {
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className="rounded-lg px-3 py-2 text-sm text-ink-2 transition-colors hover:bg-raised hover:text-ink"
                  >
                    {item.label}
                  </Link>
                );
              }

              const open = openDropdown === item.label;
              return (
                <div
                  key={item.label}
                  className="relative"
                  onMouseEnter={() => setOpenDropdown(item.label)}
                  onMouseLeave={() => setOpenDropdown(null)}
                >
                  <button
                    className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-ink-2 transition-colors hover:bg-raised hover:text-ink"
                    aria-expanded={open}
                    onClick={() => setOpenDropdown(open ? null : item.label)}
                  >
                    {item.label}
                    {chevron}
                  </button>

                  {open && (
                    <div className="absolute top-full left-0 z-50 pt-2">
                      <div className="rounded-xl border border-hairline bg-card p-2 shadow-[0_8px_24px_rgba(31,27,22,0.08)]">
                        {hasGroups(item) ? (
                          <div className="flex gap-2">
                            {item.groups.map((group) => (
                              <div key={group.label} className="w-56">
                                <p className="px-3 pt-2 pb-1 text-xs text-ink-3">{group.label}</p>
                                {group.items.map((child) => (
                                  <Link
                                    key={child.label}
                                    href={child.href}
                                    {...external(child)}
                                    className="block rounded-lg px-3 py-2 text-sm text-ink transition-colors hover:bg-raised"
                                  >
                                    {child.label}
                                  </Link>
                                ))}
                              </div>
                            ))}
                          </div>
                        ) : hasChildren(item) ? (
                          <div className="w-60">
                            {item.children.map((child) => (
                              <Link
                                key={child.label}
                                href={child.href}
                                className="block rounded-lg px-3 py-2 text-sm text-ink transition-colors hover:bg-raised"
                              >
                                {child.label}
                              </Link>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="hidden items-center gap-1 md:flex">
            <Link
              href={member.href}
              className="rounded-lg px-3 py-2 text-sm text-ink-2 transition-colors hover:bg-raised hover:text-ink"
            >
              {member.label}
            </Link>
            <Link
              href="/donate"
              className="flex h-9 items-center rounded-lg bg-accent px-4 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
            >
              Donate
            </Link>
          </div>

          <button
            className="rounded-lg p-2 text-ink md:hidden"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Menu"
            aria-expanded={mobileOpen}
          >
            <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
              {mobileOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="max-h-[80vh] overflow-y-auto border-t border-hairline bg-paper px-4 py-2 md:hidden">
          {nav.map((item) => (
            <div key={item.label}>
              {hasHref(item) ? (
                <Link
                  href={item.href}
                  className="block rounded-lg px-3 py-3 text-[0.9375rem] text-ink"
                  onClick={() => setMobileOpen(false)}
                >
                  {item.label}
                </Link>
              ) : (
                <>
                  <button
                    className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-start text-[0.9375rem] text-ink"
                    aria-expanded={openDropdown === item.label}
                    onClick={() => setOpenDropdown(openDropdown === item.label ? null : item.label)}
                  >
                    {item.label}
                    {chevron}
                  </button>
                  {openDropdown === item.label && (
                    <div className="ps-3 pb-2">
                      {(hasGroups(item) ? item.groups.flatMap((g) => g.items) : hasChildren(item) ? item.children : []).map(
                        (child) => (
                          <Link
                            key={child.label}
                            href={child.href}
                            {...external(child)}
                            className="block rounded-lg px-3 py-2 text-sm text-ink-2"
                            onClick={() => setMobileOpen(false)}
                          >
                            {child.label}
                          </Link>
                        ),
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
          <Link
            href={member.href}
            className="block rounded-lg px-3 py-3 text-[0.9375rem] text-ink"
            onClick={() => setMobileOpen(false)}
          >
            {member.label}
          </Link>
          <div className="px-3 py-3">
            <Link
              href="/donate"
              className="flex h-11 items-center justify-center rounded-lg bg-accent text-sm font-medium text-white"
              onClick={() => setMobileOpen(false)}
            >
              Donate
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
