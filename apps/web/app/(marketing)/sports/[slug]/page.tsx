import type { CSSProperties } from "react";
import { notFound } from "next/navigation";

import { DocPage } from "@/components/marketing/doc-page";
import { getAll, getPage } from "@/lib/marketing/content";
import { docMetadata } from "@/lib/marketing/seo";

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getAll("sport")).map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const doc = await getPage("sport", (await params).slug);
  return doc ? docMetadata(doc) : {};
}

/** A sport page. The sport's tint (a brand programme colour) is scoped to the page as `--sport-tint`. */
export default async function SportPage({ params }: { params: Promise<{ slug: string }> }) {
  const doc = await getPage("sport", (await params).slug);
  if (!doc) notFound();
  const style = { "--sport-tint": `var(--programme-${doc.theme.tint})` } as CSSProperties;
  return (
    <div data-sport={doc.slug} style={style}>
      <DocPage doc={doc} />
    </div>
  );
}
