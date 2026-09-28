import { OG_CONTENT_TYPE, OG_SIZE, renderOg } from "@/lib/marketing/og";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Academorix Intelligence: coaching insight, explained. Coming soon.";

export default async function Image() {
  return renderOg({
    eyebrow: "Academorix Intelligence",
    title: "Coaching insight, explained",
    subtitle: "Assistants for coaches, owners, athletes and parents. Humans decide.",
    badge: "Coming soon",
  });
}
