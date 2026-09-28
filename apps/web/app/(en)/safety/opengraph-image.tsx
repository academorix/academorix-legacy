import { OG_CONTENT_TYPE, OG_SIZE, renderOg } from "@/lib/marketing/og";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Academorix guardian safety: the safest place your child trains";

export default async function Image() {
  return renderOg({
    eyebrow: "Guardian safety",
    title: "The safest place your child trains",
    subtitle: "Pickup codes, a live session tracker, enforced photo consent and an access log families can read.",
    badge: "Enforced by the system",
  });
}
