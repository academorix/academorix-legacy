import { notFound } from "next/navigation";

import { DocPage } from "@/components/marketing/doc-page";
import { getAll, getPage } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

type Params = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export async function generateStaticParams() {
  const docs = await getAll("solution");
  return docs.map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: Params) {
  const { slug } = await params;
  const doc = await getPage("solution", slug);
  return doc ? docMetadata(doc) : {};
}

export default async function SolutionPage({ params }: Params) {
  const { slug } = await params;
  const doc = await getPage("solution", slug);
  if (!doc) notFound();
  return <DocPage doc={doc} />;
}
