import { notFound } from "next/navigation";

import { DocPage } from "@/components/marketing/doc-page";
import { getPage } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

export async function generateMetadata() {
  const doc = await getPage("page", "sports");
  return doc ? docMetadata(doc) : {};
}

export default async function SportsPage() {
  const doc = await getPage("page", "sports");
  if (!doc) notFound();
  return <DocPage doc={doc} />;
}
