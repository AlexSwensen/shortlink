"use client";

import { Button } from "@shortlink/ui/components/button";
import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { copyText } from "@/lib/clipboard";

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
        const url = shortUrl(slug);
        if (await copyText(url)) {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } else {
          // Last resort: show the link in a prompt so it can be selected and copied by hand.
          window.prompt("Copy this short link:", url);
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  );
}
