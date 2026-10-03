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

/** The longest request the assistant keeps (characters). */
export const ASSISTANT_MAX_PROMPT = 2000;

/** The assistants the console offers. */
export const ASSISTANT_KINDS = ["coach", "academy", "athlete", "parent"] as const;
