"use client";

import { Skeleton } from "@shortlink/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";

import { useTRPC } from "@/utils/trpc";

import { CopyButton, shortUrl } from "./copy-button";
import QrCodeCard from "./qr-code-card";
import StatsPanel from "./stats-panel";

// Everything for one link: its details, QR code and analytics.
export default function LinkAnalytics({ id }: { id: string }) {
  const trpc = useTRPC();
  const link = useQuery(trpc.links.get.queryOptions({ id }));

  if (link.isLoading) {
    return <Skeleton className="h-40 w-full" />;
  }

  if (link.error || !link.data) {
    return <p className="text-sm text-destructive">{link.error?.message ?? "Link not found"}</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 className="flex items-center text-xl font-semibold">
            {link.data.title || `/${link.data.slug}`}
            <CopyButton slug={link.data.slug} />
          </h2>
          <p className="text-sm break-all text-muted-foreground">
            {shortUrl(link.data.slug)} → {link.data.targetUrl}
          </p>
          {link.data.locked ? (
            <p className="text-xs text-muted-foreground">
              Locked: this link can never be unlocked or deleted.
            </p>
          ) : null}
          {!link.data.enabled ? (
            <p className="text-xs text-destructive">This link is disabled.</p>
          ) : null}
        </div>
        <QrCodeCard slug={link.data.slug} />
      </div>
      <StatsPanel key={id} linkId={id} />
    </div>
  );
}
