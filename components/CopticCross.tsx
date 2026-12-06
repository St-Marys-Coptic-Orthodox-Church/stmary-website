// A flat Coptic cross: four equal arms, each ending in a short crossbar.
// Used as the logo mark and as the marker on event dates.
export default function CopticCross({ className = "", title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect x="10" y="3" width="4" height="18" rx="0.5" />
      <rect x="3" y="10" width="18" height="4" rx="0.5" />
      <rect x="7" y="2" width="10" height="2.5" rx="0.5" />
      <rect x="7" y="19.5" width="10" height="2.5" rx="0.5" />
      <rect x="2" y="7" width="2.5" height="10" rx="0.5" />
      <rect x="19.5" y="7" width="2.5" height="10" rx="0.5" />
    </svg>
  );
}
