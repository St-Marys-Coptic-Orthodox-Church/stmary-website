import Link from "next/link";

const LANGUAGES = ["All", "English", "Arabic"] as const;

function href(base: string, lang: string, page: number) {
  const params = new URLSearchParams();
  if (lang !== "All") params.set("lang", lang);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function readListParams(params: { [key: string]: string | string[] | undefined }) {
  const lang = typeof params.lang === "string" && ["English", "Arabic"].includes(params.lang) ? params.lang : "All";
  const page = Math.max(1, Number(params.page) || 1);
  return { lang, page };
}

export function LanguageFilter({ base, lang, total }: { base: string; lang: string; total: number }) {
  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
      <div className="flex gap-1 rounded-lg border border-hairline bg-card p-1" role="group" aria-label="Language">
        {LANGUAGES.map((l) => (
          <Link
            key={l}
            href={href(base, l, 1)}
            aria-current={l === lang ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
              l === lang ? "bg-raised text-ink" : "text-ink-2 hover:text-ink"
            }`}
          >
            {l === "Arabic" ? <span lang="ar">العربية</span> : l}
          </Link>
        ))}
      </div>
      <p className="text-sm text-ink-3 tabular-nums">{total.toLocaleString("en-US")} total</p>
    </div>
  );
}

export function Pager({ base, lang, page, pages }: { base: string; lang: string; page: number; pages: number }) {
  if (pages <= 1) return null;
  return (
    <nav className="mt-12 flex items-center justify-between border-t border-hairline pt-6 text-sm" aria-label="Pages">
      {page > 1 ? (
        <Link href={href(base, lang, page - 1)} className="tap font-medium text-accent hover:text-accent-hover">
          Newer
        </Link>
      ) : (
        <span />
      )}
      <span className="text-ink-3 tabular-nums">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link href={href(base, lang, page + 1)} className="tap font-medium text-accent hover:text-accent-hover">
          Older
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
