import { permanentRedirect } from "next/navigation";

/** The family page moved to `/ru/solutions/families`; keep old links working (308). */
export default function FamiliesPage() {
  permanentRedirect("/ru/solutions/families");
}
