"use client";

import { useState } from "react";

type Point = { day: string; clicks: number };

// Picks a 1/2/5 x 10^n step so the y-axis has about four round-numbered gridlines.
function niceStep(max: number) {
  const raw = Math.max(max, 1) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / magnitude;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  // Scan counts are whole numbers, so never use a fractional step.
  return Math.max(1, nice * magnitude);
}

// `day` is a local calendar date (YYYY-MM-DD), so format it as UTC to avoid shifting it again.
function formatDay(day: string, long = false) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(long && { weekday: "short", year: "numeric" }),
  });
}

export default function ScansChart({ data }: { data: Point[] }) {
  const [hovered, setHovered] = useState<number | null>(null);

  const total = data.reduce((sum, d) => sum + d.clicks, 0);
  const step = niceStep(Math.max(...data.map((d) => d.clicks), 0));
  const top = Math.max(...data.map((d) => d.clicks), 0);
  const yMax = Math.max(step, Math.ceil(top / step) * step);
  const ticks = Array.from({ length: yMax / step + 1 }, (_, i) => i * step);
  const labelEvery = Math.ceil(data.length / 6);
  const active = hovered === null ? null : data[hovered];
  const showValues = data.length <= 14;

  return (
    <div className="space-y-2">
      <div className="h-4 text-xs text-muted-foreground">
        {active ? (
          <>
            <span className="font-medium text-foreground">{formatDay(active.day, true)}</span>
            {": "}
            {active.clicks} {active.clicks === 1 ? "scan" : "scans"}
          </>
        ) : (
          `${total} ${total === 1 ? "scan" : "scans"} in this period`
        )}
      </div>

      <div className="flex gap-2">
        <div className="relative h-36 w-8 shrink-0 text-right text-[10px] text-muted-foreground tabular-nums">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 -translate-y-1/2"
              style={{ bottom: `${(tick / yMax) * 100}%` }}
            >
              {tick}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative h-36" onMouseLeave={() => setHovered(null)}>
            {ticks.map((tick) => (
              <div
                key={tick}
                className="absolute inset-x-0 border-t border-dashed border-border"
                style={{ bottom: `${(tick / yMax) * 100}%` }}
              />
            ))}
            <div className="absolute inset-0 flex gap-0.5">
              {data.map((d, i) => (
                <div
                  key={d.day}
                  className="relative flex h-full flex-1 items-end"
                  onMouseEnter={() => setHovered(i)}
                >
                  <div
                    className={`w-full ${hovered === i ? "bg-primary" : "bg-primary/70"}`}
                    style={{
                      height: `${(d.clicks / yMax) * 100}%`,
                      minHeight: d.clicks > 0 ? 2 : 0,
                    }}
                  />
                  {showValues && d.clicks > 0 ? (
                    <span
                      className="absolute inset-x-0 text-center text-[10px] tabular-nums"
                      style={{ bottom: `calc(${(d.clicks / yMax) * 100}% + 2px)` }}
                    >
                      {d.clicks}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          <div className="mt-1 flex gap-0.5 text-[10px] text-muted-foreground">
            {data.map((d, i) => (
              <div key={d.day} className="relative h-3 flex-1">
                {i % labelEvery === 0 ? (
                  <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">
                    {formatDay(d.day)}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
