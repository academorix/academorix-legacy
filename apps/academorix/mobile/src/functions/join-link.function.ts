import { normalizeReferralCode } from "@academorix/domain";

/*
 * Family-invite links, `https://academorix.com/join/<token>` (also `/ar/join/…`, `/ru/join/…`),
 * full URL or path. The invite email carries it; iOS / Android open the app on it (associated
 * domains, `/join/*`), `+native-intent.tsx` routes it to `src/app/join/[token].tsx`.
 */
const JOIN_PATH =
  /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]*)?\/(?:(?:ar|ru)\/)?join\/([A-Za-z0-9_-]+)\/?(\?[^#]*)?(?:#.*)?$/i;

/**
 * ACA-2952: the fragment form, `https://academorix.com/join#token=…` (behind the server flag
 * `identity.appLinksInFragment`) and the site's fallback button `academorix://join#token=…`.
 */
const JOIN_FRAGMENT =
  /^(?:(?:https?:\/\/[^/]*)?\/(?:(?:ar|ru)\/)?join|academorix:\/\/join)\/?(\?[^#]*)?#(.*)$/i;

/** The join route; a friend's referral code (`?ref=`, row 15.25) survives, nothing else does. */
export function joinPathOf(path: string): string | null {
  const f = JOIN_FRAGMENT.exec(path);
  if (f) {
    const frag = new URLSearchParams(f[2] ?? "");
    const token = frag.get("token");
    if (!token || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
    const ref = normalizeReferralCode(
      frag.get("ref") ?? new URLSearchParams(f[1] ?? "").get("ref"),
    );
    return ref ? `/join/${token}?ref=${ref}` : `/join/${token}`;
  }
  const m = JOIN_PATH.exec(path);
  if (!m) return null;
  const ref = normalizeReferralCode(new URLSearchParams(m[2] ?? "").get("ref"));
  return ref ? `/join/${m[1]}?ref=${ref}` : `/join/${m[1]}`;
}

/** A bare invite code (the token part of the link), as typed on "I have an invite". */
const BARE_TOKEN = /^[A-Za-z0-9_-]{8,}$/;

/** "I have an invite" (spec 057 V.32): the pasted link or the code alone → the join route. */
export function inviteRouteOf(input: string): string | null {
  const value = input.trim();
  return joinPathOf(value) ?? (BARE_TOKEN.test(value) ? `/join/${value}` : null);
}
