import Image from "next/image";
import Link from "next/link";
import { LanguageFilter, Pager, readListParams } from "@/components/ListControls";
import { PageHeader } from "@/components/SectionHeader";
import { getSiteText } from "@/lib/theme";
import { getArticles, paginate } from "@/lib/content";
import { formatDate, textDirection } from "@/lib/format";

export const metadata = { title: "Articles – St. Mary's Coptic Orthodox Church" };

export default async function ArticlesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const text = await getSiteText();
  const { lang, page } = readListParams(await searchParams);
  const all = await getArticles();
  const filtered = lang === "All" ? all : all.filter((a) => a.language === lang);
  const { items, pages, page: current, total } = paginate(filtered, page);

  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <PageHeader title="Weekly articles" subtitle={text.articlesSubtitle} />
      <LanguageFilter base="/articles" lang={lang} total={total} />

      {items.length === 0 ? (
        <p className="py-8 text-[0.9375rem] text-ink-2">No articles yet.</p>
      ) : (
        <ul>
          {items.map((a) => (
            <li key={a.id} className="border-b border-hairline">
              <Link href={`/articles/${a.id}`} className="group grid gap-6 py-6 sm:grid-cols-[1fr_160px]">
                <div>
                  <p className="text-sm text-ink-3">
                    {formatDate(a.date)}
                    {a.author ? ` · ${a.author}` : ""}
                  </p>
                  <h2
                    className="mt-1 font-display text-[1.375rem] leading-snug text-ink transition-colors group-hover:text-accent"
                    {...textDirection(a.title)}
                  >
                    {a.title}
                  </h2>
                  {a.excerpt && (
                    <p className="mt-2 line-clamp-2 text-sm leading-6 text-ink-2" {...textDirection(a.excerpt)}>
                      {a.excerpt}
                    </p>
                  )}
                </div>
                {a.coverImage && (
                  <div className="relative hidden aspect-[4/3] overflow-hidden rounded-xl bg-raised sm:block">
                    <Image src={a.coverImage} alt="" fill className="object-cover" sizes="160px" />
                  </div>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Pager base="/articles" lang={lang} page={current} pages={pages} />
    </div>
  );
}
