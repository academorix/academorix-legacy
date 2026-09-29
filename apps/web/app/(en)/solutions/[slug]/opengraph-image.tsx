import { getAll, getPage } from "@/lib/marketing/content";
import { OG_CONTENT_TYPE, OG_SIZE, renderDocOg } from "@/lib/marketing/og";
import { SITE_NAME } from "@/lib/marketing/site";

type Params = { params: Promise<{ slug: string }> };

// Static metadata keeps these cards prerendered per slug (generateImageMetadata would make them
// on-demand). The alt is the brand name; the card's words all come from the document.
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = SITE_NAME;

export async function generateStaticParams() {
  return (await getAll("solution")).map((d) => ({ slug: d.slug }));
}

export default async function Image({ params }: Params) {
  const doc = await getPage("solution", (await params).slug);
  const hero = doc?.sections.find((s) => s._type === "solutionHero");
  return renderDocOg(doc, { eyebrow: hero?.cardLabel });
}
