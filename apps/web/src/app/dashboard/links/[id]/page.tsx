import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/services";

import LinkDetail from "./link-detail";

export default async function LinkDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect("/login");
  }

  const { id } = await params;
  return <LinkDetail id={id} />;
}
