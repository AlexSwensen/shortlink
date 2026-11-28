"use client";

import { Button } from "@shortlink/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@shortlink/ui/components/card";
import { Download } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

import { shortUrl } from "./copy-button";

const QR_OPTIONS = {
  errorCorrectionLevel: "M",
  margin: 4,
  color: { dark: "#000000", light: "#ffffff" },
} as const;

function download(href: string, filename: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
}

export default function QrCodeCard({ slug }: { slug: string }) {
  const [png, setPng] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(shortUrl(slug), { ...QR_OPTIONS, width: 1024 }).then((url) => {
      if (!cancelled) setPng(url);
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function downloadSvg() {
    const svg = await QRCode.toString(shortUrl(slug), { ...QR_OPTIONS, type: "svg" });
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    download(url, `qr-${slug}.svg`);
    URL.revokeObjectURL(url);
  }

  return (
    <Card size="sm" className="w-full md:w-56">
      <CardHeader>
        <CardTitle>QR code</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="aspect-square w-full bg-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
          {png ? (
            <img src={png} alt={`QR code for ${shortUrl(slug)}`} className="size-full" />
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            disabled={!png}
            onClick={() => png && download(png, `qr-${slug}.png`)}
          >
            <Download /> PNG
          </Button>
          <Button size="sm" variant="outline" className="flex-1" onClick={downloadSvg}>
            <Download /> SVG
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
