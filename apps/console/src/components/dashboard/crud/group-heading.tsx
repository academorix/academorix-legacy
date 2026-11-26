/** The heading of one group of rows (R1-12): its name and how many rows fall in it. */
export function GroupHeading({ label, count }: { label: string; count: number }) {
  return (
    <h3 className="type-label flex items-center gap-2 px-4 py-2 text-muted">
      <bdi>{label}</bdi>
      <span className="tabular-nums">{count}</span>
    </h3>
  );
}
