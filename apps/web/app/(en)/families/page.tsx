import { permanentRedirect } from "next/navigation";

/** The family page moved to `/solutions/parents`; keep old links working (308). */
export default function FamiliesPage() {
  permanentRedirect("/solutions/parents");
}
