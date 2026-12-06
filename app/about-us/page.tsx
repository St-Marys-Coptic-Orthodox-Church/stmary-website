import Link from "next/link";
import Markdown from "@/components/Markdown";
import { PageHeader } from "@/components/SectionHeader";
import { getSiteText } from "@/lib/theme";
import { getPage } from "@/lib/content";

export const metadata = { title: "About Us – St. Mary's Coptic Orthodox Church" };

// These sections are edited in the CMS under Pages, by document ID.
const SECTIONS = [
  { id: "coptic-church-history", fallbackTitle: "History of the Coptic Church" },
  { id: "church-etiquette", fallbackTitle: "Attending Church Etiquette" },
  { id: "dress-code", fallbackTitle: "Dress Code" },
];

export default async function AboutPage() {
  const text = await getSiteText();
  const pages = await Promise.all(SECTIONS.map((s) => getPage(s.id)));

  return (
    <div className="mx-auto max-w-6xl px-6 py-16">
      <PageHeader title="About our church" subtitle={text.aboutSubtitle} />

      <div className="grid gap-12 md:grid-cols-[200px_1fr]">
        <nav className="hidden md:block" aria-label="On this page">
          <ul className="sticky top-24 space-y-2 text-sm">
            <li>
              <a href="#history" className="text-ink-2 transition-colors hover:text-ink">
                History of St. Mary&apos;s
              </a>
            </li>
            {SECTIONS.map((s, i) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-ink-2 transition-colors hover:text-ink">
                  {pages[i]?.title ?? s.fallbackTitle}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="max-w-2xl space-y-16">
          <section id="history" className="scroll-mt-24">
            <h2 className="font-display text-[1.75rem] leading-tight text-ink">History of St. Mary&apos;s</h2>
            <Markdown className="mt-4">{text.historyText}</Markdown>
            <p className="mt-4">
              <Link href="/staff" className="text-[0.9375rem] font-medium text-accent hover:text-accent-hover">
                Meet our clergy
              </Link>
            </p>
          </section>

          {SECTIONS.map((s, i) => {
            const page = pages[i];
            if (!page) return null;
            return (
              <section key={s.id} id={s.id} className="scroll-mt-24">
                <h2 className="font-display text-[1.75rem] leading-tight text-ink">{page.title}</h2>
                <Markdown className="mt-4">{page.body}</Markdown>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
