import { shareableCard, type PlayerCardView, type ShareDecision } from "@academorix/domain";

/*
 * Share rules the share sheet applies before anything leaves the phone — pure, so they are
 * unit-tested (`share.test.ts`). The permission itself is never decided here: it comes from
 * the server's answer (`AwardView.share`) or the domain helpers that encode the consent rule
 * (`cardShareDecision` / `certificateShareDecision`). This file only combines that answer
 * with who is looking. The public name is `publicShareName` from `@academorix/domain` — the
 * same helper the server's snapshot uses.
 */

/**
 * The card as the shared PICTURE shows it (ACA-3607): the consent decision's own rule
 * (`shareableCard` from `@academorix/domain`, the one the console's share uses), with the first
 * name alone even on an adult's card. No group, no age group ("vs U10"), no surname. Throws when
 * the decision refuses the share, so the picture can't be built without the check.
 */
export function sharePictureCard<C extends PlayerCardView>(
  card: C,
  firstName: string,
  decision: ShareDecision,
): C {
  return shareableCard(card, { firstName }, decision, { firstNameOnly: true });
}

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

/** One privacy check the card share sheet lists (ACA-3607, board MobileFamilyPlayerCard frame 9). */
export type CardShareCheck = "firstName" | "drawn" | "noPicture" | "link";

/**
 * The privacy checks the card share sheet lists, each one true of what leaves the phone:
 * - `firstName`: the name is shortened (`short`, see `shortPublicName`), so the picture, the
 *   caption and the link's snapshot carry the first name alone (`cardShareName`), never a team or
 *   academy name;
 * - `drawn`: a picture goes, and it carries the drawn character only (`sharePortrait`);
 * - `noPicture`: no photo consent, so no picture goes at all (an adult's caption-only share);
 * - `link`: a public link that expires goes with it.
 */
export function cardShareChecks(input: {
  gate: Extract<ShareGate, { kind: "allowed" }>;
  short: boolean;
}): CardShareCheck[] {
  const out: CardShareCheck[] = [];
  if (input.short) out.push("firstName");
  out.push(input.gate.image ? "drawn" : "noPicture");
  if (input.gate.link) out.push("link");
  return out;
}

/** The share sheet's text: the message, then the link on its own line (when there is one). */
export function shareMessage(text: string, url: string | null | undefined): string {
  return url ? `${text}\n${url}` : text;
}

/** The locale the public snapshot is written in, from the app's catalog. */
export function shareLocale(catalog: string): "en" | "ar" {
  return catalog === "ar" ? "ar" : "en";
}

const SHARE_PATH =
  /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]*)?\/(?:ar\/)?s\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/i;

/**
 * The in-app route for a share link (`/s/<token>`), from an incoming universal / app link —
 * `https://academorix.com/s/<token>` or `/ar/s/<token>`, full URL or path. `null` otherwise.
 */
export function sharePathOf(path: string): string | null {
  const m = SHARE_PATH.exec(path);
  return m ? `/s/${m[1]}` : null;
}
