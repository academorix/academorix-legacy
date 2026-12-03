/**
 * The assistant's privacy rule, shared by every client and the backend: record kinds it may
 * never be given — not even their ids — on either side of the wire.
 */
export const ASSISTANT_DENIED_KINDS = [
  "safeguarding",
  "safeguarding-case",
  "concern",
  "medical",
  "medical-profile",
  "injury",
  "incident",
  "clearance",
] as const;

const DENIED = new Set<string>(ASSISTANT_DENIED_KINDS);

/** True when a kind touches safeguarding or medical records. */
export function isDeniedAssistantKind(kind: string | null | undefined): boolean {
  if (!kind) return false;
  const k = kind.trim().toLowerCase();
  return DENIED.has(k) || k.startsWith("safeguarding") || k.startsWith("medical");
}

/**
 * The medical and safeguarding vocabulary, one list for every client and the backend (FS-5: the phone
 * and the API had their own). `ASSISTANT_SENSITIVE_KEY_PATTERN` is for record keys and field names
 * (substring match, deliberately broad: a false positive costs a missing field, a false negative
 * leaks a child's health or welfare data). `ASSISTANT_SENSITIVE_TEXT_PATTERN` is the same
 * vocabulary for free text (labels, topics), on word boundaries so a name such as "Casey" survives
 * while "Omar – injury update" does not.
 */
export const ASSISTANT_SENSITIVE_KEY_PATTERN =
  /medic|allerg|injur|concern|safeguard|case|incident|disclos|diagnos|health|condition|welfare|safety|wellbeing/i;

export const ASSISTANT_SENSITIVE_TEXT_PATTERN =
  /\b(medic\w*|allerg\w*|injur\w*|concerns?|safeguard\w*|cases?|incidents?|disclos\w*|diagnos\w*|health\w*|conditions?|welfare|safety|wellbeing)\b/i;

/** The longest request the assistant keeps (characters). */
export const ASSISTANT_MAX_PROMPT = 2000;

/**
 * The version of the notice an owner / admin accepts when turning Academorix AI on for the academy
 * (what is sent, to whom, guardian consent, no health or safeguarding details in free text).
 * Turning AI on without accepting this version is refused; the acceptance (who, when, version)
 * is recorded in the `ai_settings.changed` audit event. Bump it when the notice text changes.
 */
export const AI_NOTICE_VERSION = "2026-12-03.1"; // hosted on AWS in Milan, Italy, for now; no model named
// 2026-12-03.1 (ACA-3137, the owner-signed interim EU hosting package of 3 Dec 2026; signed by the
// owner, 3 Dec 2026, FIG-88; CTO ruling 3 Dec 2026, wave e3): the "To whom" line says the data is
// hosted on Amazon Web Services in Milan, Italy, for now (it said Google Cloud in Doha, Qatar), and
// drops "outside Qatar" (the package's rule: name the current place, never "outside X"); each
// processor still names where it processes. Every processor and no-training statement is word for
// word the 2026-11-30.1 text. An academy that accepted 2026-11-30.1 reads as off until an owner or
// admin accepts this one (addendum decision D3). Production has no academies yet.
// 2 Dec 2026 (owner, FIG-88): the Arabic product name changed from «ذكاء أكاديموريكس» to
// «أكاديموريكس AI». Name only, non-material: no re-consent, the version stays 2026-11-30.1;
// counsel confirms after launch.
// 2026-11-30.1 (ACA-2872 r6): the notice names no model and no "if Academorix switches to it"
// clause, so it stays true however the model tiers change. Every processor, place, hosting and
// no-training statement is unchanged word for word. An academy that accepted 2026-11-23.1 reads as
// off until an owner or admin accepts this one (addendum decision D3).
// 2026-11-23.1 (ACA-2125, DPA v1.0 section 8): the data is hosted on Google Cloud in Doha, Qatar,
// not stored in the UAE; processed outside Qatar by the same two sub-processors. Bedrock stays
// allowed (BEDROCK_NOTICE_FROM 2026-11-13.1 is older). An academy that accepted 2026-11-13.1 reads
// as off until an owner or admin accepts this one (addendum decision D3).
// 2026-11-13.1 (apps/academorix/docs/src/internal/policies/ai-consent-texts.md A9): the data is stored in the UAE and processed
// outside it by one of two sub-processors, Anthropic's Claude API in the United States or Amazon
// Bedrock (GLM-5) in the EU (Sweden) if Academorix switches to it. An academy that accepted
// 2026-11-11.3 reads as off until an owner or admin accepts this one (addendum decision D3).

/**
 * The version of the words an owner or admin reads before turning on match video AI outside the US
 * (CTO decision 26 Nov 2026 on ACA-1422): the message `setting.ai.video.ask.outsideUs.description`
 * in every full catalogue (en, ar, ru, fr, es, pt-BR). Change it in the same commit as those words:
 * the switch then reads as off until an admin accepts the new words. One constant for both sides
 * (ACA-2499): the server checks an acceptance against it, and the console sends the one its own
 * build shows, so a console still showing older words is refused (`ai_video_wording_required`)
 * instead of recording an acceptance of words nobody saw.
 */
export const VIDEO_OUTSIDE_US_WORDING_VERSION = "2026-11-27.1";

/** The assistants the console offers. */
export const ASSISTANT_KINDS = ["coach", "academy", "athlete", "parent"] as const;
