/*
 * Family-invite links, `https://academorix.com/join/<token>` (also `/ar/join/…`, `/ru/join/…`),
 * full URL or path. The invite email carries it; iOS / Android open the app on it (associated
 * domains, `/join/*`), `+native-intent.tsx` routes it to `app/join/[token].tsx`.
 */
const JOIN_PATH =
  /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]*)?\/(?:(?:ar|ru)\/)?join\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/i;

export function joinPathOf(path: string): string | null {
  const m = JOIN_PATH.exec(path);
  return m ? `/join/${m[1]}` : null;
}
