/*
 * The element id a link fragment names. A malformed fragment (`#%E0%A4%A`) makes
 * `decodeURIComponent` throw, which would crash the lightbox and the route effects on a mere link;
 * here it names nothing. Pure, so both callers and a node test share it.
 */
export function safeHash(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, ""));
  } catch {
    return "";
  }
}
