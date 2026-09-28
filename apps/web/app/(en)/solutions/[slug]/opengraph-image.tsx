import { getAll, getPage } from "@/lib/marketing/content";
import { OG_CONTENT_TYPE, OG_SIZE, renderOg } from "@/lib/marketing/og";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Academorix solutions for academies, clubs, schools and families";

export async function generateStaticParams() {
  const docs = await getAll("solution");
  return docs.map((d) => ({ slug: d.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const doc = await getPage("solution", slug);
  return renderOg({
    eyebrow: doc ? `For ${doc.title.toLowerCase()}` : "Solutions",
    title: doc?.title ?? "Academorix",
    subtitle: doc?.summary,
  });
}
