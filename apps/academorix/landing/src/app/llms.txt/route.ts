import { getSiteFacts } from "@/src/functions/marketing/facts.function";
import { FACTS_LABELS } from "@/src/functions/marketing/facts-labels.function";
import { llmsTxt } from "@/src/functions/marketing/llms.function";

/** Prerendered with the pages; a content change in Sanity revalidates it through its tags. */
export const dynamic = "force-static";

/**
 * `/llms.txt` (GEO audit L11): the site's facts for AI assistants, in English, built from the
 * same content the pages render (`getSiteFacts`). Nothing personal, nothing invented.
 */
export async function GET(): Promise<Response> {
  const body = llmsTxt(await getSiteFacts("en"), FACTS_LABELS.en);
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
