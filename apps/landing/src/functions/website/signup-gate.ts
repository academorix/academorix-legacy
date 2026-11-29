/**
 * ACA-2135 (owner scope, 23 Nov 2026): while self-serve sign-up is by invitation only — the
 * Ops-global setting `signup.inviteOnly`, which the website endpoint's public catalogue carries as
 * `signup.inviteOnly` — every "Start free trial" call to action on the landing reads "Book a demo"
 * and leads to the demo request. With the setting off (the default) nothing changes.
 *
 * A call to action is any `{ label | title, href }` in a document or the navigation whose href is
 * the console's self-serve sign-up (`console:/sign-up`, or `/sign-up` on any origin once
 * `localizeHrefs` has resolved it). The plan a card names (`?plan=pro`) carries over to the demo
 * request, as the build-time fallback for a missing console does. Pure: the content loader passes
 * the demo's words and href in the page's language (`src/constants/marketing/content/index.ts`).
 */

export interface SignupGate {
  /** The public catalogue's `signup.inviteOnly` (false when the endpoint did not answer). */
  inviteOnly: boolean;
  /** "Book a demo" in the page's language, and the demo page's href for that language. */
  demo: { label: string; href: string };
}

/** The console's self-serve sign-up, before or after `localizeHrefs` resolved it. */
export function isSignupCta(href: string): boolean {
  if (href.startsWith("console:"))
    return href.slice("console:".length).split(/[?#]/)[0] === "/sign-up";
  try {
    return new URL(href, "https://landing.invalid").pathname.replace(/\/$/, "") === "/sign-up";
  } catch {
    return false;
  }
}

const queryOf = (href: string): string => {
  const i = href.indexOf("?");
  return i < 0 ? "" : (href.slice(i).split("#")[0] ?? "");
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function walk(node: unknown, gate: SignupGate): unknown {
  if (Array.isArray(node)) {
    let out: unknown[] | null = null;
    node.forEach((item, i) => {
      const next = walk(item, gate);
      if (next !== item) {
        out ??= [...node];
        out[i] = next;
      }
    });
    return out ?? node;
  }
  if (!isRecord(node)) return node;
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(node)) {
    const next = walk(v, gate);
    if (next !== v) {
      out ??= { ...node };
      out[k] = next;
    }
  }
  const self = out ?? node;
  if (typeof self.href === "string" && isSignupCta(self.href)) {
    const textKey =
      typeof self.label === "string" ? "label" : typeof self.title === "string" ? "title" : null;
    if (textKey)
      return {
        ...self,
        [textKey]: gate.demo.label,
        href: `${gate.demo.href}${queryOf(self.href)}`,
      };
  }
  return self;
}

/**
 * `doc` with every sign-up call to action turned into "Book a demo" while sign-up is by invitation
 * only; `doc` itself (the same object) otherwise.
 */
export function gateSignupCtas<T>(doc: T, gate: SignupGate): T {
  return gate.inviteOnly ? (walk(doc, gate) as T) : doc;
}
