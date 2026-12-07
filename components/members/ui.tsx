// Shared bits for the member pages, in the site's existing style.

export const primaryButton =
  "inline-flex h-11 items-center justify-center rounded-lg bg-accent px-5 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-60";
export const secondaryButton =
  "inline-flex h-11 items-center justify-center rounded-lg border border-hairline px-5 text-sm font-medium text-ink transition-colors hover:bg-raised disabled:opacity-60";
export const linkButton = "text-sm font-medium text-accent transition-colors hover:text-accent-hover";
export const inputClass =
  "h-11 w-full rounded-lg border border-hairline bg-card px-3 text-[0.9375rem] text-ink focus:border-accent focus:outline-none";

export function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-sm text-ink-2">{label}</span>
      {children}
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-lg border px-4 py-3 text-sm ${
        tone === "error" ? "border-accent/30 bg-accent/5 text-accent" : "border-hairline bg-card text-ink-2"
      }`}
    >
      {children}
    </p>
  );
}

export function Card({ children }: { children: React.ReactNode }) {
  return <section className="rounded-xl border border-hairline bg-card p-6">{children}</section>;
}

export const RELATION_LABELS: Record<string, string> = {
  head: "Head of family",
  spouse: "Spouse",
  son: "Son",
  daughter: "Daughter",
  father: "Father",
  mother: "Mother",
  brother: "Brother",
  sister: "Sister",
  grandfather: "Grandfather",
  grandmother: "Grandmother",
  grandson: "Grandson",
  granddaughter: "Granddaughter",
  other: "Other",
  ward: "Ward",
};

export function RelationSelect({
  value,
  onChange,
  options = Object.keys(RELATION_LABELS),
}: {
  value: string;
  onChange: (value: string) => void;
  options?: string[];
}) {
  return (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose…</option>
      {options.map((r) => (
        <option key={r} value={r}>
          {RELATION_LABELS[r]}
        </option>
      ))}
    </select>
  );
}
