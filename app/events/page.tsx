import Link from "next/link";
import CopticCross from "@/components/CopticCross";
import { PageHeader } from "@/components/SectionHeader";
import { getSiteText } from "@/lib/theme";
import { getEvents, getEventsByTime, type Event } from "@/lib/content";
import { eventParts, textDirection } from "@/lib/format";
import { churchDay, monthGrid, monthLabel, readMonth, shiftMonth } from "@/lib/calendar";

export const metadata = { title: "Events – St. Mary's Coptic Orthodox Church" };

type Item = Event & { id: string };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthHref = (month: string) => `/events?month=${month}#calendar`;

function whenText(e: Item) {
  if (e.isRecurring && e.recurringPattern) return e.recurringPattern;
  const when = eventParts(e.startDate);
  // Midnight means a date-only event (many imported from the old site).
  return when.time === "12:00 AM" ? when.full : `${when.full}, ${when.time}`;
}

function EventList({ items, anchors = false }: { items: Item[]; anchors?: boolean }) {
  return (
    <ul>
      {items.map((e) => {
        const when = eventParts(e.startDate);
        return (
          <li key={e.id} id={anchors ? `event-${e.id}` : undefined} className="flex scroll-mt-24 gap-5 border-b border-hairline py-5">
            <div className="flex w-16 shrink-0 flex-col items-center rounded-lg border border-hairline bg-card py-2 text-ink">
              <CopticCross className="size-3 text-accent" />
              <span className="mt-1 text-xs text-ink-2">{when.month}</span>
              <span className="text-xl leading-none font-medium tabular-nums">{when.day}</span>
            </div>
            <div className="min-w-0">
              <h3 className="text-[1rem] text-ink" {...textDirection(e.title)}>
                {e.title}
              </h3>
              <p className="mt-1 text-sm text-ink-2">
                {whenText(e)}
                {e.location ? ` · ${e.location}` : ""}
              </p>
              {e.body && (
                <p className="mt-2 text-sm leading-6 text-ink-2" {...textDirection(e.body)}>
                  {e.body}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const text = await getSiteText();
  const month = readMonth((await searchParams).month);
  const { upcoming } = await getEventsByTime();
  // Recurring events have no single date, so they stay out of the calendar.
  const dated = (await getEvents()).filter((e) => !e.isRecurring && e.startDate);

  const byDay = new Map<string, Item[]>();
  for (const e of dated) {
    const day = churchDay(e.startDate);
    byDay.set(day, [...(byDay.get(day) ?? []), e]);
  }
  const inMonth = dated.filter((e) => churchDay(e.startDate).startsWith(month));
  const today = churchDay(new Date().toISOString());

  // Months that have events, newest first, grouped by year for the jump list.
  const years = new Map<string, string[]>();
  for (const m of [...new Set(dated.map((e) => churchDay(e.startDate).slice(0, 7)))].sort().reverse()) {
    years.set(m.slice(0, 4), [...(years.get(m.slice(0, 4)) ?? []), m]);
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <PageHeader title="Events" subtitle={text.eventsSubtitle} />
      {upcoming.length === 0 ? (
        <p className="text-[0.9375rem] text-ink-2">No upcoming events are listed right now.</p>
      ) : (
        <EventList items={upcoming} />
      )}

      <section id="calendar" className="mt-16 scroll-mt-24">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="font-display text-[1.375rem] text-ink">{monthLabel(month)}</h2>
          <nav className="flex items-center gap-1 text-sm" aria-label="Months">
            <Link href={monthHref(shiftMonth(month, -1))} className="tap rounded-md px-3 py-1.5 text-accent hover:bg-raised" aria-label="Previous month">
              ‹ {monthLabel(shiftMonth(month, -1), "short")}
            </Link>
            <Link href="/events#calendar" className="tap rounded-md px-3 py-1.5 text-ink-2 hover:bg-raised hover:text-ink">
              Today
            </Link>
            <Link href={monthHref(shiftMonth(month, 1))} className="tap rounded-md px-3 py-1.5 text-accent hover:bg-raised" aria-label="Next month">
              {monthLabel(shiftMonth(month, 1), "short")} ›
            </Link>
          </nav>
        </div>

        {/* The grid needs room; on phones the month's list below is enough. */}
        <table className="hidden w-full table-fixed border-collapse text-left sm:table">
          <thead>
            <tr>
              {WEEKDAYS.map((d) => (
                <th key={d} scope="col" className="pb-2 text-xs font-normal text-ink-3">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {monthGrid(month).map((week, i) => (
              <tr key={i}>
                {week.map((day, j) => {
                  const events = day ? (byDay.get(day) ?? []) : [];
                  return (
                    <td key={j} className={`h-24 border border-hairline p-1.5 align-top ${day ? "bg-card" : ""}`}>
                      {day && (
                        <>
                          <span
                            className={`inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums ${
                              day === today ? "bg-accent text-white" : "text-ink-2"
                            }`}
                          >
                            {Number(day.slice(8))}
                          </span>
                          {events.slice(0, 3).map((e) => (
                            <a
                              key={e.id}
                              href={`#event-${e.id}`}
                              className="mt-0.5 block truncate rounded bg-raised px-1 text-xs text-ink hover:text-accent"
                              title={e.title}
                              {...textDirection(e.title)}
                            >
                              {e.title}
                            </a>
                          ))}
                          {events.length > 3 && <p className="mt-0.5 px-1 text-xs text-ink-3">+{events.length - 3} more</p>}
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>

        {inMonth.length === 0 ? (
          <p className="mt-6 text-[0.9375rem] text-ink-2">No events in {monthLabel(month)}.</p>
        ) : (
          <div className="mt-6">
            <EventList items={inMonth} anchors />
          </div>
        )}

        {years.size > 0 && (
          <details className="mt-10 rounded-lg border border-hairline bg-card p-4">
            <summary className="cursor-pointer text-sm font-medium text-ink">All months with events</summary>
            <dl className="mt-4 space-y-3 text-sm">
              {[...years].map(([year, months]) => (
                <div key={year} className="flex flex-wrap gap-x-1 gap-y-1">
                  <dt className="w-14 shrink-0 py-1 font-medium text-ink tabular-nums">{year}</dt>
                  {months.map((m) => (
                    <dd key={m}>
                      <Link
                        href={monthHref(m)}
                        aria-current={m === month ? "page" : undefined}
                        className={`tap rounded-md px-2 py-1 ${m === month ? "bg-raised text-ink" : "text-accent hover:bg-raised"}`}
                      >
                        {monthLabel(m, "short")}
                      </Link>
                    </dd>
                  ))}
                </div>
              ))}
            </dl>
          </details>
        )}
      </section>
    </div>
  );
}
