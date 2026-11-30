// Small inline icons (no icon font). `ne` nudges up-right on hover, `s` nudges down.
export function ArrowNE() {
  return (
    <svg className="arrow ne" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3.5 8.5 8.5 3.5M4.5 3.5h4v4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
export function ArrowS() {
  return (
    <svg className="arrow s" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M6 2.5v7M3 6.5l3 3 3-3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
