import { notFound } from "next/navigation";

import { DocPage } from "@/components/marketing/doc-page";
import { getPage } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

export async function generateMetadata() {
  const doc = await getPage("page", "trust");
  return doc ? docMetadata(doc) : {};
}

export default async function TrustPage() {
  const doc = await getPage("page", "trust");
  if (!doc) notFound();
  return <DocPage doc={doc} />;
}
