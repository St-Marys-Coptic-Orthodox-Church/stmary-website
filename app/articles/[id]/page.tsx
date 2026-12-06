import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import Markdown from "@/components/Markdown";
import { getArticle } from "@/lib/content";
import { formatDate, textDirection } from "@/lib/format";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props) {
  const article = await getArticle((await params).id);
  return { title: article ? `${article.title} – St. Mary's Coptic Orthodox Church` : "Article" };
}

export default async function ArticlePage({ params }: Props) {
  const article = await getArticle((await params).id);
  if (!article) notFound();
  const direction = textDirection(article.title + (article.body ?? "").slice(0, 200));

  return (
    <article className="mx-auto max-w-2xl px-6 py-16">
      <Link href="/articles" className="text-sm font-medium text-accent hover:text-accent-hover">
        Weekly articles
      </Link>
      <header className="mt-6 border-b border-hairline pb-8" {...direction}>
        <h1 className="font-display text-4xl leading-tight text-ink">{article.title}</h1>
        <p className="mt-3 text-sm text-ink-2">
          <span dir="ltr">{formatDate(article.date)}</span>
          {article.author ? <> · {article.author}</> : null}
        </p>
      </header>

      {article.coverImage && (
        <div className="relative mt-8 aspect-[3/2] overflow-hidden rounded-xl bg-raised">
          <Image src={article.coverImage} alt="" fill className="object-cover" sizes="(max-width: 768px) 100vw, 672px" priority />
        </div>
      )}

      <div className="mt-8" {...direction}>
        <Markdown>{article.body}</Markdown>
      </div>

      {article.pdfUrl && (
        <p className="mt-10 border-t border-hairline pt-6">
          <a href={article.pdfUrl} target="_blank" rel="noopener noreferrer" className="text-[0.9375rem] font-medium text-accent hover:text-accent-hover">
            Download as PDF
          </a>
        </p>
      )}
    </article>
  );
}
