/**
 * A certificate number or a QR token in the address is a credential of its own: it never goes to
 * analytics or to an error report. `maskPrivatePath` turns the address into its route
 * (`/c/:token`, `/check/:number`), with or without a language prefix, a query or a hash. Pure, so
 * the client analytics, the error scrubber and the node test all use the one rule.
 */
const PRIVATE = /^(\/(?:[a-z]{2,3}(?:-[a-z]{2,4})?))?\/(c|check)\/[^/?#]+/i;

export function maskPrivatePath(path: string): string {
  return path.replace(PRIVATE, (_m, locale: string | undefined, kind: string) => {
    const k = kind.toLowerCase();
    return `${locale ?? ""}/${k}/${k === "c" ? ":token" : ":number"}`;
  });
}

/** The same for a full URL (an error report's request URL); the query and hash go too. */
export function maskPrivateUrl(url: string): string {
  const cut = url.split(/[?#]/)[0] ?? url;
  try {
    const u = new URL(cut);
    return `${u.origin}${maskPrivatePath(u.pathname)}`;
  } catch {
    return maskPrivatePath(cut);
  }
}
