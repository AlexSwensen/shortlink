"use client";

import { Button } from "@shortlink/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@shortlink/ui/components/card";
import { Input } from "@shortlink/ui/components/input";
import { Label } from "@shortlink/ui/components/label";
import { Skeleton } from "@shortlink/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Lock, QrCode, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import { CopyButton, shortUrl } from "./copy-button";
import LinkAnalytics from "./link-analytics";
import StatsPanel from "./stats-panel";

function CreateLinkForm() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [slug, setSlug] = useState("");

  const create = useMutation(
    trpc.links.create.mutationOptions({
      onSuccess: (created) => {
        toast.success(`Created ${shortUrl(created?.slug ?? "")}`);
        setUrl("");
        setSlug("");
        queryClient.invalidateQueries(trpc.links.pathFilter());
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate({ url: url.trim(), slug: slug.trim() || undefined });
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>New short link</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="flex-1 space-y-1">
            <Label htmlFor="url">Destination URL</Label>
            <Input
              id="url"
              type="url"
              required
              placeholder="https://example.com/some/long/path"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="space-y-1 md:w-48">
            <Label htmlFor="slug">Custom slug (optional)</Label>
            <Input
              id="slug"
              placeholder="auto-generated"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Creating..." : "Create"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function LinksTable({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const links = useQuery(trpc.links.list.queryOptions());

  const refresh = () => queryClient.invalidateQueries(trpc.links.pathFilter());
  const update = useMutation(
    trpc.links.update.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(error.message),
    }),
  );
  const lock = useMutation(
    trpc.links.lock.mutationOptions({
      onSuccess: refresh,
      onError: (error) => toast.error(error.message),
    }),
  );
  const remove = useMutation(
    trpc.links.delete.mutationOptions({
      onSuccess: (_data, { id }) => {
        if (id === selectedId) onSelect(null);
        refresh();
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  if (links.isLoading) {
    return <Skeleton className="h-32 w-full" />;
  }

  if (!links.data?.length) {
    return (
      <p className="text-sm text-muted-foreground">No links yet. Create your first one above.</p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-2 pr-4 font-medium">Short link</th>
            <th className="py-2 pr-4 font-medium">Destination</th>
            <th className="py-2 pr-4 text-right font-medium">Scans</th>
            <th className="py-2 pr-4 text-right font-medium">Unique</th>
            <th className="py-2 pr-4 font-medium">Status</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {links.data.map((l) => (
            <tr key={l.id} className={`border-t ${l.id === selectedId ? "bg-muted/50" : ""}`}>
              <td className="py-2 pr-4 whitespace-nowrap">
                <button
                  type="button"
                  className="font-medium hover:underline"
                  onClick={() => onSelect(l.id)}
                >
                  /{l.slug}
                </button>
                <CopyButton slug={l.slug} />
                {l.locked ? (
                  <span
                    role="img"
                    aria-label="Locked"
                    title="Locked: this link can never be unlocked or deleted"
                    className="ml-1 inline-flex align-middle text-muted-foreground"
                  >
                    <Lock className="size-3.5" />
                  </span>
                ) : null}
              </td>
              <td className="max-w-64 truncate py-2 pr-4" title={l.targetUrl}>
                {l.title ? `${l.title} · ` : ""}
                {l.targetUrl}
              </td>
              <td className="py-2 pr-4 text-right tabular-nums">{l.clicks}</td>
              <td className="py-2 pr-4 text-right tabular-nums">{l.uniqueVisitors}</td>
              <td className="py-2 pr-4">
                <Button
                  size="xs"
                  variant={l.enabled ? "secondary" : "outline"}
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: l.id, enabled: !l.enabled })}
                >
                  {l.enabled ? "Active" : "Disabled"}
                </Button>
              </td>
              <td className="py-2 text-right whitespace-nowrap">
                <Button size="xs" variant="outline" onClick={() => onSelect(l.id)}>
                  <BarChart3 /> Analytics
                </Button>
                <Button size="xs" variant="outline" className="ml-1" onClick={() => onSelect(l.id)}>
                  <QrCode /> QR
                </Button>
                {l.locked ? null : (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Lock link"
                    title="Lock this link permanently"
                    disabled={lock.isPending}
                    onClick={() => {
                      if (
                        confirm(
                          `Lock /${l.slug}?\n\nA locked link can never be unlocked or deleted. This cannot be undone.`,
                        )
                      ) {
                        lock.mutate({ id: l.id });
                      }
                    }}
                  >
                    <Lock />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Delete link"
                  title={l.locked ? "Locked links can't be deleted" : undefined}
                  disabled={remove.isPending || l.locked}
                  onClick={() => {
                    if (confirm(`Delete /${l.slug} and all of its scan data?`)) {
                      remove.mutate({ id: l.id });
                    }
                  }}
                >
                  <Trash2 />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AnalyticsSection({
  selectedId,
  onSelect,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const trpc = useTRPC();
  const links = useQuery(trpc.links.list.queryOptions());

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-medium">Analytics for</h2>
        <select
          aria-label="Choose a link"
          className="h-8 border bg-background px-2 text-xs"
          value={selectedId ?? ""}
          // Look the id up by position instead of trusting the DOM value (index 0 is the overview).
          onChange={(e) => onSelect(links.data?.[e.target.selectedIndex - 1]?.id ?? null)}
        >
          <option value="">All links (overview)</option>
          {links.data?.map((l) => (
            <option key={l.id} value={l.id}>
              /{l.slug} ({l.clicks} scans)
            </option>
          ))}
        </select>
        {selectedId ? (
          <Link
            href={`/dashboard/links/${selectedId}`}
            className="text-xs text-muted-foreground hover:underline"
          >
            Open full page
          </Link>
        ) : null}
      </div>
      {selectedId ? <LinkAnalytics key={selectedId} id={selectedId} /> : <StatsPanel />}
    </section>
  );
}

export default function Dashboard() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const analyticsRef = useRef<HTMLDivElement>(null);

  function select(id: string | null) {
    setSelectedId(id);
    if (id) {
      analyticsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <div className="container mx-auto max-w-5xl space-y-8 overflow-y-auto px-4 py-6">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <CreateLinkForm />
      <section className="space-y-3">
        <h2 className="text-lg font-medium">Links</h2>
        <LinksTable selectedId={selectedId} onSelect={select} />
      </section>
      <div ref={analyticsRef} className="scroll-mt-4">
        <AnalyticsSection selectedId={selectedId} onSelect={select} />
      </div>
    </div>
  );
}
