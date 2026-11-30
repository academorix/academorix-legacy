/*
 * Threat PI (prompt injection), docs/security/threat-model-ai-surface.md: untrusted content never
 * shares a turn with write tools. Pure.
 *
 * What a turn may read decides what it may do. The person's own question, the academy's records
 * read through allow-listed tools and our own help corpus are trusted inputs. Content someone
 * else wrote and the person only carried in is not: a file they attached (a forwarded PDF, a
 * screenshot of a chat), a web page the provider fetched, a forwarded message or the body of an
 * inbound email on the email channel, any third-party text. A turn that holds any of these is
 * offered no write tool at all, so text hidden in that content can't steer a write, not even one
 * that would still wait on the person's approval.
 */

export type TurnSource =
  /** The person's own question or answer, typed in an Academorix surface or a linked channel. */
  | "person"
  /** Allow-listed facts read as the person through the owning services. */
  | "own_records"
  /** Academorix's own help corpus and Help Centre articles. */
  | "help_corpus"
  /** A file the person attached (its content was written by anyone). */
  | "attachment"
  /** A page the provider's web search or fetch read. */
  | "web"
  /** A message forwarded into a channel conversation (WhatsApp / Telegram "forwarded"). */
  | "inbound_forwarded"
  /** The body of an inbound email on the email channel, quoted replies included. */
  | "email_body"
  /** Any other text written by someone other than the person. */
  | "third_party_text";

const UNTRUSTED: ReadonlySet<TurnSource> = new Set<TurnSource>([
  "attachment",
  "web",
  "inbound_forwarded",
  "email_body",
  "third_party_text",
]);

/** Whether this source carries text someone other than the person wrote. */
export const isUntrustedSource = (s: TurnSource): boolean => UNTRUSTED.has(s);

/** Whether a turn holding these sources may be offered write tools. */
export function writesAllowedWith(sources: readonly TurnSource[]): boolean {
  return !sources.some(isUntrustedSource);
}

/**
 * The sources of a chat question: attachments make it untrusted (ACA-1513 files), and so does
 * content a channel adapter marked as written by someone else (ACA-2717: a forwarded message, an
 * inbound email body).
 */
export function chatTurnSources(q: {
  attachments?: readonly string[] | null;
  untrusted?: readonly TurnSource[] | null;
}): TurnSource[] {
  const base: TurnSource[] = q.attachments?.length
    ? ["person", "own_records", "attachment"]
    : ["person", "own_records"];
  const marked = (q.untrusted ?? []).filter((s) => isUntrustedSource(s) && !base.includes(s));
  return [...base, ...new Set(marked)];
}

/** The tools a turn may be offered: every write removed while it holds untrusted content. */
export function toolsForSources<T extends { kind: string }>(
  tools: readonly T[],
  sources: readonly TurnSource[],
): T[] {
  return writesAllowedWith(sources) ? [...tools] : tools.filter((t) => t.kind !== "write");
}
