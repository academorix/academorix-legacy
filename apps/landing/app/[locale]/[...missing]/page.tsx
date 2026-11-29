import { notFound } from "next/navigation";

/** Any path no route matches renders this locale's 404 (`../not-found.tsx`), inside its layout. */
export default function Missing() {
  notFound();
}
