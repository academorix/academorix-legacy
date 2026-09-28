import type { AnyDoc } from "@/lib/marketing/content";

import { SectionRenderer } from "./sections/section-renderer";

/** Renders a content document through the page builder. */
export function DocPage({ doc }: { doc: AnyDoc }) {
  return <SectionRenderer doc={doc} sections={doc.sections} />;
}
