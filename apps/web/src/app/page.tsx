import { buttonVariants } from "@shortlink/ui/components/button";
import Link from "next/link";

export default function Home() {
  return (
    <div className="container mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-24 text-center">
      <h1 className="text-3xl font-bold">shortlink</h1>
      <p className="text-muted-foreground">A private URL shortener with scan analytics.</p>
      <Link href="/dashboard" className={buttonVariants()}>
        Open dashboard
      </Link>
    </div>
  );
}
