import { notFound } from "next/navigation";

import { DocPage } from "@/components/marketing/doc-page";
import { getPage } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

export async function generateMetadata() {
  const doc = await getPage("page", "safety");
  return doc ? docMetadata(doc) : {};
}

export default async function SafetyPage() {
  const doc = await getPage("page", "safety");
  if (!doc) notFound();
  return <DocPage doc={doc} />;
}
