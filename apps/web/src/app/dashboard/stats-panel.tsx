"use client";

import { Button } from "@shortlink/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@shortlink/ui/components/card";
import { Skeleton } from "@shortlink/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { useTRPC } from "@/utils/trpc";

import BarList from "./bar-list";
import { countryName, formatLocation } from "./geo-format";
import ScansChart from "./scans-chart";

const RANGES = [7, 30, 90] as const;

function StatCard({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</div>
        {hint ? <div className="text-xs text-muted-foreground">{hint}</div> : null}
      </CardContent>
    </Card>
  );
}

function formatPercent(part: number, total: number) {
  return total === 0 ? "0%" : `${Math.round((part / total) * 100)}%`;
}

// Stats for one link, or for every link when `linkId` is omitted.
export default function StatsPanel({ linkId }: { linkId?: string }) {
  const trpc = useTRPC();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const stats = useQuery(
    trpc.links.stats.queryOptions({
      id: linkId,
      days,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  );

  const data = stats.data;

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Analytics</h2>
        <div className="flex gap-1">
          {RANGES.map((range) => (
            <Button
              key={range}
              size="sm"
              variant={range === days ? "default" : "outline"}
              onClick={() => setDays(range)}
            >
              {range}d
            </Button>
          ))}
        </div>
      </div>

      {!data ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Scans" value={data.clicks} />
            <StatCard label="Unique visitors" value={data.uniqueVisitors} />
            <StatCard
              label="New visitors"
              value={data.newVisitorClicks}
              hint={`${formatPercent(data.newVisitorClicks, data.clicks)} of scans`}
            />
            <StatCard
              label="Returning"
              value={data.returningVisitorClicks}
              hint={`${formatPercent(data.returningVisitorClicks, data.clicks)} of scans`}
            />
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <Card size="sm" className="md:col-span-3">
              <CardHeader>
                <CardTitle>Scans per day</CardTitle>
              </CardHeader>
              <CardContent>
                <ScansChart data={data.byDay} />
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle>Devices</CardTitle>
              </CardHeader>
              <CardContent>
                <BarList
                  total={data.clicks}
                  empty="No scans yet."
                  rows={data.byDevice
                    .toSorted((a, b) => b.clicks - a.clicks)
                    .map((d) => ({ key: d.deviceType, label: d.deviceType, value: d.clicks }))}
                />
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle>Countries</CardTitle>
              </CardHeader>
              <CardContent>
                <BarList
                  total={data.clicks}
                  empty="No location data yet. Scans only get a location when the visitor's IP reaches the server (not on localhost)."
                  rows={data.byCountry.map((c) => ({
                    key: c.country ?? "",
                    label: countryName(c.country ?? ""),
                    value: c.clicks,
                  }))}
                />
              </CardContent>
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle>Top cities</CardTitle>
              </CardHeader>
              <CardContent>
                <BarList
                  total={data.clicks}
                  empty="No city data yet."
                  rows={data.byCity.map((c) => ({
                    key: `${c.city}|${c.region}|${c.country}`,
                    label: formatLocation(c),
                    value: c.clicks,
                  }))}
                />
              </CardContent>
            </Card>
          </div>

          <Card size="sm">
            <CardHeader>
              <CardTitle>Recent scans</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {data.recent.length === 0 ? (
                <p className="text-sm text-muted-foreground">No scans yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="py-1 pr-4 font-medium">When</th>
                      <th className="py-1 pr-4 font-medium">Device</th>
                      <th className="py-1 pr-4 font-medium">OS / Browser</th>
                      <th className="py-1 pr-4 font-medium">Location</th>
                      <th className="py-1 pr-4 font-medium">Visitor</th>
                      <th className="py-1 font-medium">Referrer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((c) => (
                      <tr key={c.id} className="border-t">
                        <td className="py-1 pr-4 whitespace-nowrap">
                          {new Date(c.clickedAt).toLocaleString()}
                        </td>
                        <td className="py-1 pr-4 capitalize">{c.deviceType}</td>
                        <td className="py-1 pr-4">
                          {[c.os, c.browser].filter(Boolean).join(" / ") || "Unknown"}
                        </td>
                        <td className="py-1 pr-4">{formatLocation(c)}</td>
                        <td className="py-1 pr-4">{c.isNewVisitor ? "New" : "Returning"}</td>
                        <td className="max-w-48 truncate py-1">{c.referrer || "Direct"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
