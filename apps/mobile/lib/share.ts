/*
 * Share rules the share sheet applies before anything leaves the phone — pure, so they are
 * unit-tested (`share.test.ts`). The permission itself is never decided here: it comes from
 * the server's answer (`AwardView.share`) or the domain helpers that encode the consent rule
 * (`cardShareDecision` / `certificateShareDecision`). This file only combines that answer
 * with who is looking. The public name is `publicShareName` from `@academorix/domain` — the
 * same helper the server's snapshot uses.
 */

/** What the share control shows for one achievement. */
export type ShareGate =
  /** Share. `link`: ask for a public link (needs photo consent, like the server). */
  | { kind: "allowed"; minor: boolean; image: boolean; link: boolean }
  /** A minor's record without a guardian's photo consent — nothing leaves the phone. */
  | { kind: "needsConsent" }
  /** The minor themself: a guardian (or staff) shares on their behalf. */
  | { kind: "minorSelf" };

/**
 * Combines the consent answer with the viewer. `viewerIsSubject` is true when the signed-in
 * person is the athlete being shared (`me.athleteId`); a minor can't share themself publicly.
 */
export function shareGate(input: {
  decision: { allowed: boolean; minor: boolean; image?: boolean };
  viewerIsSubject: boolean;
}): ShareGate {
  const { decision, viewerIsSubject } = input;
  if (decision.minor && viewerIsSubject) return { kind: "minorSelf" };
  if (!decision.allowed) return { kind: "needsConsent" };
  const image = decision.image ?? true;
  // The server refuses a link without photo consent (`failed_precondition`), so an adult
  // without it shares the caption only instead of hitting a guaranteed error.
  return { kind: "allowed", minor: decision.minor, image, link: image };
}

/**
 * Whether the public name is shortened to "Omar K." (`publicShareName`'s `minor` flag): always,
 * except for an adult sharing their own achievement — the server's snapshot rule.
 */
export function shortPublicName(input: { minor: boolean; viewerIsSubject: boolean }): boolean {
  return input.minor || !input.viewerIsSubject;
}

/** The share sheet's text: the message, then the link on its own line (when there is one). */
export function shareMessage(text: string, url: string | null | undefined): string {
  return url ? `${text}\n${url}` : text;
}

/** The locale the public snapshot is written in, from the app's catalog. */
export function shareLocale(catalog: string): "en" | "ar" | "ru" {
  return catalog === "ar" || catalog === "ru" ? catalog : "en";
}

const SHARE_PATH =
  /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]*)?\/(?:ar\/|ru\/)?s\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/i;

/**
 * The in-app route for a share link (`/s/<token>`), from an incoming universal / app link —
 * `https://academorix.com/s/<token>`, `/ar/s/<token>` or `/ru/s/<token>`, full URL or path. `null` otherwise.
 */
export function sharePathOf(path: string): string | null {
  const m = SHARE_PATH.exec(path);
  return m ? `/s/${m[1]}` : null;
}
