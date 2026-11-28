"use client";

import { Button } from "@shortlink/ui/components/button";
import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function shortUrl(slug: string) {
  return `${window.location.origin}/${slug}`;
}

export function CopyButton({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Copy short link"
      onClick={async () => {
        await navigator.clipboard.writeText(shortUrl(slug));
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  );
}
