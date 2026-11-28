"use client";

import Link from "next/link";

import LinkAnalytics from "../../link-analytics";

export default function LinkDetail({ id }: { id: string }) {
  return (
    <div className="container mx-auto max-w-5xl space-y-6 overflow-y-auto px-4 py-6">
      <Link href="/dashboard" className="text-xs text-muted-foreground hover:underline">
        ← Back to dashboard
      </Link>
      <LinkAnalytics id={id} />
    </div>
  );
}
