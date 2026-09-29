import { getAll, getPage, getSiteSettings } from "@/lib/marketing/content";
import { OG_COLORS, OG_CONTENT_TYPE, OG_SIZE, renderDocOg } from "@/lib/marketing/og";
import { SITE_NAME } from "@/lib/marketing/site";

type Params = { params: Promise<{ slug: string }> };

// Static metadata keeps these cards prerendered per slug (generateImageMetadata would make them
// on-demand). The alt is the brand name; the card's words all come from the document.
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = SITE_NAME;

export async function generateStaticParams() {
  return (await getAll("sport")).map((d) => ({ slug: d.slug }));
}

export default async function Image({ params }: Params) {
  const [doc, settings] = await Promise.all([
    getPage("sport", (await params).slug),
    getSiteSettings("en"),
  ]);
  return renderDocOg(doc, {
    eyebrow: doc ? `${doc.title} · ${SITE_NAME}` : SITE_NAME,
    badge: doc?.status === "roadmap" ? settings.labels.sports.plannedCard : undefined,
    tint: doc ? OG_COLORS[doc.theme.tint] : OG_COLORS.volt,
  });
}
