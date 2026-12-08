import Image from "next/image";
import Markdown from "@/components/Markdown";
import { PageHeader } from "@/components/SectionHeader";
import { getSiteText } from "@/lib/theme";
import { getStaff, type StaffMember } from "@/lib/content";

export const metadata = { title: "Clergy – St. Mary's Coptic Orthodox Church" };

function Portrait({ person }: { person: StaffMember }) {
  if (person.photo) {
    return (
      <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl bg-raised">
        <Image src={person.photo} alt={person.name} fill className="object-cover" sizes="(max-width: 768px) 100vw, 240px" />
      </div>
    );
  }
  return <div className="aspect-[4/5] w-full rounded-xl bg-raised" aria-hidden />;
}

export default async function StaffPage() {
  const text = await getSiteText();
  const all = await getStaff();
  const clergy = all.filter((p) => p.type === "Clergy");
  const others = all.filter((p) => p.type !== "Clergy");

  return (
    <div className="mx-auto max-w-5xl px-6 py-16">
      <PageHeader title="Clergy" subtitle={text.clergySubtitle} />

      {all.length === 0 && <p className="text-[0.9375rem] text-ink-2">No clergy listed yet.</p>}

      <div className="space-y-12">
        {clergy.map((person) => (
          <article key={person.id} className="grid gap-8 border-b border-hairline pb-12 sm:grid-cols-[240px_1fr]">
            <Portrait person={person} />
            <div>
              <h2 className="font-display text-[1.75rem] leading-tight text-ink">{person.name}</h2>
              <p className="mt-1 text-[0.9375rem] text-ink-2">{person.title}</p>
              <Markdown className="mt-4">{person.body}</Markdown>
              {(person.email || person.phone) && (
                <p className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  {person.email && (
                    <a href={`mailto:${person.email}`} className="tap text-accent hover:text-accent-hover">
                      {person.email}
                    </a>
                  )}
                  {person.phone && (
                    <a href={`tel:${person.phone.replace(/[^\d+]/g, "")}`} className="tap text-accent tabular-nums hover:text-accent-hover">
                      {person.phone}
                    </a>
                  )}
                </p>
              )}
            </div>
          </article>
        ))}
      </div>

      {others.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-6 font-display text-[1.75rem] leading-tight text-ink">Deacons and servants</h2>
          <ul className="grid gap-x-12 sm:grid-cols-2">
            {others.map((person) => (
              <li key={person.id} className="border-b border-hairline py-4">
                <p className="text-[0.9375rem] text-ink">{person.name}</p>
                <p className="text-sm text-ink-2">{person.title}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
