import { LanguageFilter, Pager, readListParams } from "@/components/ListControls";
import { PageHeader } from "@/components/SectionHeader";
import { getSiteText } from "@/lib/theme";
import { getSermons, paginate } from "@/lib/content";
import { formatDate, textDirection } from "@/lib/format";

export const metadata = { title: "Sermons – St. Mary's Coptic Orthodox Church" };

export default async function SermonsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const text = await getSiteText();
  const { lang, page } = readListParams(await searchParams);
  const all = await getSermons();
  const filtered = lang === "All" ? all : all.filter((s) => s.language === lang);
  const { items, pages, page: current, total } = paginate(filtered, page);

  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <PageHeader title="Sermons" subtitle={text.sermonsSubtitle} />
      <LanguageFilter base="/sermons" lang={lang} total={total} />

      {items.length === 0 ? (
        <p className="py-8 text-[0.9375rem] text-ink-2">No sermons yet.</p>
      ) : (
        <ul>
          {items.map((s) => (
            <li key={s.id} className="grid gap-2 border-b border-hairline py-5 sm:grid-cols-[136px_1fr_auto] sm:items-baseline sm:gap-6">
              <p className="text-sm text-ink-3 tabular-nums">{formatDate(s.date, "short")}</p>
              <div>
                <h2 className="text-[1rem] leading-snug text-ink" {...textDirection(s.title)}>
                  {s.title}
                </h2>
                {s.speaker && <p className="mt-1 text-sm text-ink-2">{s.speaker}</p>}
                {s.body && (
                  <p className="mt-2 line-clamp-2 text-sm leading-6 text-ink-2" {...textDirection(s.body)}>
                    {s.body}
                  </p>
                )}
              </div>
              <div className="flex gap-4 text-sm font-medium">
                {s.videoUrl && (
                  <a href={s.videoUrl} target="_blank" rel="noopener noreferrer" className="tap text-accent hover:text-accent-hover">
                    Watch
                  </a>
                )}
                {s.audioUrl && (
                  <a href={s.audioUrl} target="_blank" rel="noopener noreferrer" className="tap text-accent hover:text-accent-hover">
                    Listen
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Pager base="/sermons" lang={lang} page={current} pages={pages} />
    </div>
  );
}
