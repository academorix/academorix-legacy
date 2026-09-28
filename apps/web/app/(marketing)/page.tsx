import { DocPage } from "@/components/marketing/doc-page";
import { JsonLd } from "@/components/marketing/json-ld";
import { getPage } from "@/lib/marketing/content";
import { SOFTWARE_LD, docMetadata } from "@/lib/marketing/seo";
import { notFound } from "next/navigation";

export async function generateMetadata() {
  const doc = await getPage("page", "home");
  return doc ? docMetadata(doc, { absoluteTitle: true }) : {};
}

export default async function HomePage() {
  const doc = await getPage("page", "home");
  if (!doc) notFound();
  return (
    <>
      <DocPage doc={doc} />
      <JsonLd data={SOFTWARE_LD} />
    </>
  );
}
