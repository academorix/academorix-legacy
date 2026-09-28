import { getAll, getPage } from "@/lib/marketing/content";
import { OG_COLORS, OG_CONTENT_TYPE, OG_SIZE, renderOg } from "@/lib/marketing/og";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Academorix for your sport";

export async function generateStaticParams() {
  return (await getAll("sport")).map((d) => ({ slug: d.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const doc = await getPage("sport", (await params).slug);
  return renderOg({
    eyebrow: doc ? `${doc.title} · Academorix` : "Academorix",
    title: doc?.sections.find((s) => s._type === "sportHero")?.title ?? doc?.title ?? "Every sport",
    subtitle: doc?.summary,
    badge: doc?.status === "roadmap" ? "Planned card" : undefined,
    tint: doc ? OG_COLORS[doc.theme.tint] : OG_COLORS.volt,
  });
}
