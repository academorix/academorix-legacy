import { permanentRedirect } from "next/navigation";

/** The family page moved to `/ar/solutions/families`; keep old links working (308). */
export default function FamiliesPage() {
  permanentRedirect("/ar/solutions/families");
}
