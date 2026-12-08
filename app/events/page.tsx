import CopticCross from "@/components/CopticCross";
import { PageHeader } from "@/components/SectionHeader";
import { getSiteText } from "@/lib/theme";
import { getEventsByTime, type Event } from "@/lib/content";
import { eventParts, textDirection } from "@/lib/format";

export const metadata = { title: "Events – St. Mary's Coptic Orthodox Church" };

export default async function EventsPage() {
  const text = await getSiteText();
  const { upcoming, past } = await getEventsByTime();

  const list = (items: (Event & { id: string })[]) => (
    <ul>
      {items.map((e) => {
        const when = eventParts(e.startDate);
        return (
          <li key={e.id} className="flex gap-5 border-b border-hairline py-5">
            <div className="flex w-16 shrink-0 flex-col items-center rounded-lg border border-hairline bg-card py-2 text-ink">
              <CopticCross className="size-3 text-accent" />
              <span className="mt-1 text-xs text-ink-2">{when.month}</span>
              <span className="text-xl leading-none font-medium tabular-nums">{when.day}</span>
            </div>
            <div className="min-w-0">
              <h2 className="text-[1rem] text-ink" {...textDirection(e.title)}>
                {e.title}
              </h2>
              <p className="mt-1 text-sm text-ink-2">
                {e.isRecurring && e.recurringPattern
                  ? e.recurringPattern
                  : when.time === "12:00 AM" // midnight means a date-only event (many imported from the old site)
                    ? when.full
                    : `${when.full}, ${when.time}`}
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

  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <PageHeader title="Events" subtitle={text.eventsSubtitle} />
      {upcoming.length === 0 ? <p className="text-[0.9375rem] text-ink-2">No upcoming events are listed right now.</p> : list(upcoming)}
      {past.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-2 font-display text-[1.375rem] text-ink">Past events</h2>
          {list(past)}
        </section>
      )}
    </div>
  );
}
