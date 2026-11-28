export type BarRow = { key: string; label: string; value: number };

export default function BarList({
  rows,
  total,
  empty,
}: {
  rows: BarRow[];
  total: number;
  empty: string;
}) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{empty}</p>;
  }

  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.key} className="space-y-1">
          <div className="flex justify-between gap-2 text-xs">
            <span className="truncate capitalize">{row.label}</span>
            <span className="shrink-0 tabular-nums">
              {row.value} ({total === 0 ? 0 : Math.round((row.value / total) * 100)}%)
            </span>
          </div>
          <div className="h-1.5 bg-muted">
            <div className="h-full bg-primary" style={{ width: `${(row.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
