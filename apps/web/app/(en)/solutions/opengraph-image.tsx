import { OG_CONTENT_TYPE, OG_SIZE, renderOg } from "@/lib/marketing/og";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Academorix solutions by role and organisation";

export default async function Image() {
  return renderOg({
    eyebrow: "Solutions",
    title: "Built for everyone on the team",
    subtitle: "Owners, coaches, parents and athletes; academies, clubs, schools and swim schools.",
  });
}
