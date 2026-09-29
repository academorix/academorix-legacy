import { getPage } from "@/lib/marketing/content";
import { docOgMetadata, renderDocOg } from "@/lib/marketing/og";

export async function generateImageMetadata() {
  return docOgMetadata(await getPage("page", "safety"));
}

export default async function Image() {
  return renderDocOg(await getPage("page", "safety"));
}
