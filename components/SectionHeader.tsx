import Link from "next/link";

export default function SectionHeader({
  title,
  subtitle,
  link,
}: {
  title: string;
  subtitle?: string;
  link?: { href: string; label: string };
}) {
  return (
    <div className="mb-8 flex items-end justify-between gap-6 border-b border-hairline pb-4">
      <div>
        <h2 className="font-display text-[1.75rem] leading-tight font-normal text-ink">{title}</h2>
        {subtitle && <p className="mt-1 text-[0.9375rem] text-ink-2">{subtitle}</p>}
      </div>
      {link && (
        <Link href={link.href} className="tap shrink-0 text-sm font-medium text-accent transition-colors hover:text-accent-hover">
          {link.label}
        </Link>
      )}
    </div>
  );
}

export function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="mb-12 border-b border-hairline pb-8">
      <h1 className="font-display text-4xl leading-tight font-normal text-ink">{title}</h1>
      {subtitle && <p className="mt-2 max-w-xl text-[1.0625rem] text-ink-2">{subtitle}</p>}
    </header>
  );
}
