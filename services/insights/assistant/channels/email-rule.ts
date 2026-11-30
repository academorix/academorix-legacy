import {
  CHANNEL_COPY,
  channelForm,
  channelHeldAnswer,
  channelLocale as formLocale,
  type ChannelBlock,
} from "@academorix/domain";
import { emailLocale, type Academy, type AssistantAnswerEmailProps } from "@academorix/emails";

import type { IssueResult } from "../approvals/redeem";
import type { ApprovalEmail } from "../approvals/render";
import { approvalWords } from "../approvals/words";
import { replayVerdict } from "../security/channel-rules";
import {
  approvalRequestOf,
  channelLocale,
  type ApprovalRequest,
  type ChannelAdapter,
  type InboundMessage,
  type ReplyPart,
  type UntrustedSource,
} from "./adapter";
import {
  APPROVAL_NOT_OPEN,
  APPROVAL_NOT_OPEN_CODE,
  partOutcome,
  WRITE_SESSION_UNAVAILABLE,
  WRITE_SESSION_UNAVAILABLE_CODE,
  type ChannelReply,
  type LinkedCaller,
  type TurnOutcomeWord,
  type TurnRecord,
} from "./brain";
import { heldReasons } from "./fallback";
import { STEP_UP_REQUIRED_CODE, type ReplyLocale } from "./link-rule";

/*
 * ACA-2738 — the Academorix Assistant by email. Pure: no Encore import (the internal endpoint the
 * SES webhook hands mail to, the cache and the sender are channels/email.ts).
 *
 * Inbound arrives through the existing SES path: SES receives mail for the assistant's address, a
 * receipt rule publishes it (the whole message, at most 150 KB) to an SNS topic, and the one SES
 * webhook (services/platform/notifications/ses-webhook.ts) verifies the SNS signature, the
 * certificate host and the topic before it hands a "Received" notification from the configured
 * inbound topic to the assistant. Here, one received email at a time (`handleEmailInbound`), in
 * this order:
 *   1. the channel is configured (`email.assistantInbound.address`; "" = off, nothing is read);
 *   2. it is SES's "Received" notification (`readSesReceived`) addressed to the assistant's address;
 *   3. SES's verdicts: SPF, DKIM and DMARC must PASS (DMARC is what ties a passing SPF or DKIM
 *      domain to the From address the link is checked against: without it anyone with a domain of
 *      their own could sign mail "from" a linked address), and spam and virus must not FAIL. An
 *      unauthenticated email is never answered (no backscatter to a forged address);
 *   4. exactly one From address, not the assistant's own and not a machine (Auto-Submitted,
 *      Precedence, list headers, a delivery report, mailer-daemon / no-reply): no mail loops;
 *   5. fresh (five minutes since SES received it, `replayVerdict`) and once (SES's message id,
 *      recorded by the caller; a record that can't be made processes nothing);
 *   6. the brain (channels/brain.ts `runChannelMessage` with the linking ports): STOP / UNLINK first,
 *      the person and the academy from the live, verified email link only (the shared ACA-2718
 *      linking flow answers anyone else: a sign-in link, then the 6-digit code mailed back), THE gate
 *      (`ai.channels.email` for the academy, the person's consent, residency), the one agent;
 *   7. one reply email to the From address, through the brand email kit ("assistant-answer").
 *
 * The adapter (`emailAdapter`) translates and nothing else. What reaches the brain is the person's
 * own words: the text/plain part (else the HTML part as text), cut at the first quoted reply ("On …
 * wrote:", an Outlook header block, "-----Original Message-----"), without `>` lines or the
 * signature; the subject only when the body says nothing. Quoted text from others never reaches the
 * model. A forwarded message is kept but marks the turn untrusted (`inbound_forwarded`,
 * `email_body`: no write tool), and so does an email with no text part (HTML can hide text a person
 * never saw). Attachments are never decoded or read (the reply says so); a message/rfc822 part is an
 * attachment too. A reply email never approves: the adapter only ever hands the brain a question,
 * never an approval, a press or an answer to an ask.
 *
 * Approvals are the ACA-2724 email controls: three signed, single-use links (Approve, Change,
 * Cancel) to the signed-in page (`/ai/approve`); opening one changes nothing, the press on the page
 * runs it once as the signed-in member, and the decision comes back on `assistant-approval-decided`
 * (`handleEmailDecision`): the question resumes as the linked person (Approve in the write session,
 * which still needs a step-up in the last ten minutes; Change and Cancel as a decline) and the
 * outcome is mailed back.
 *
 * Outbound: the agent's answer goes through the channel kit (`channelForm("email")`, children by
 * first name only, guides and drafts stay in the app) after the fallback checks over the model's
 * words (`heldReasons`: a contact detail or a special-category term holds the whole answer back).
 * The server's own lines (the linking reply, STOP, a step-up, a refusal) go as they are; a sign-in
 * link in one becomes the email's button. The subject is the template's own words, never the
 * person's subject, a name or any of the answer. Nothing here logs, stores or audits an address, a
 * subject or a body.
 */

/** The largest SES notification content read (SES's SNS action carries at most 150 KB). */
export const EMAIL_MAX_CONTENT = 400 * 1024;

/** The longest question handed to the brain (the rest is cut). */
export const EMAIL_MAX_QUESTION = 4000;

/** How deep multipart parts nest before the rest is left unread, and how many parts are read. */
const MAX_DEPTH = 6;
const MAX_PARTS = 64;

/** SES's verdict words (`PASS`, `FAIL`, `GRAY`, `PROCESSING_FAILED`, `DISABLED`), or `MISSING`. */
export interface EmailVerdicts {
  spf: string;
  dkim: string;
  dmarc: string;
  spam: string;
  virus: string;
}

/** One email as the rules read it (nothing else of the message is kept). */
export interface ReceivedEmail {
  /** SES's message id: the dedupe key. */
  messageId: string;
  /** When SES received it (epoch ms; NaN when SES didn't say). */
  receivedAt: number;
  /** The envelope recipients SES accepted it for, lower case. */
  recipients: string[];
  verdicts: EmailVerdicts;
  /** The one From address, lower case, or null (none, several, or not an address). */
  from: string | null;
  /** A machine sent it (auto-reply, list, bounce, delivery report). */
  automated: boolean;
  /** The subject, decoded. */
  subject: string;
  /** The Content-Language hint, if any. */
  locale?: string;
  /** The person's own words (quoted replies, `>` lines and the signature removed). */
  own: string;
  /** A forwarded message's text, kept but untrusted ("" = none). */
  forwarded: string;
  /** A quoted reply was cut off. */
  quoted: boolean;
  /** The email had no text/plain part: its text came from HTML. */
  htmlOnly: boolean;
  /** Parts that were not read (files, images, attached emails). */
  attachments: number;
}

// --- reading SES's notification -----------------------------------------------------------------

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? { ...v } : null;

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

const verdictOf = (v: unknown): string => {
  const status = record(v)?.status;
  return typeof status === "string" && status ? status.toUpperCase() : "MISSING";
};

/** The message as a binary string (one character per byte), whatever SNS's encoding. */
function rawBinary(content: string, encoding: "base64" | "utf8"): string {
  return encoding === "base64"
    ? Buffer.from(content, "base64").toString("latin1")
    : Buffer.from(content, "utf8").toString("latin1");
}

/**
 * SES's "Received" notification (the SNS message body), or null for anything else: another
 * notification type, no message id, no content (an email over the SNS action's limit), too large.
 */
export function readSesReceived(message: string): ReceivedEmail | null {
  if (message.length > EMAIL_MAX_CONTENT * 2) return null;
  let v: unknown;
  try {
    v = JSON.parse(message);
  } catch {
    return null;
  }
  const n = record(v);
  if (!n || n.notificationType !== "Received") return null;
  const mail = record(n.mail);
  const receipt = record(n.receipt);
  const messageId = typeof mail?.messageId === "string" ? mail.messageId : "";
  if (!mail || !receipt || !/^[A-Za-z0-9._-]{1,200}$/.test(messageId)) return null;
  if (typeof n.content !== "string" || !n.content || n.content.length > EMAIL_MAX_CONTENT)
    return null;
  const encoding = record(receipt.action)?.encoding === "BASE64" ? "base64" : "utf8";
  const parsed = parseMime(rawBinary(n.content, encoding));
  const stamp =
    typeof receipt.timestamp === "string"
      ? receipt.timestamp
      : typeof mail.timestamp === "string"
        ? mail.timestamp
        : "";
  return {
    messageId,
    receivedAt: Date.parse(stamp),
    recipients: strings(receipt.recipients).map((r) => r.trim().toLowerCase()),
    verdicts: {
      spf: verdictOf(receipt.spfVerdict),
      dkim: verdictOf(receipt.dkimVerdict),
      dmarc: verdictOf(receipt.dmarcVerdict),
      spam: verdictOf(receipt.spamVerdict),
      virus: verdictOf(receipt.virusVerdict),
    },
    ...parsed,
  };
}

/** SPF, DKIM and DMARC passed, and neither the spam nor the virus scan failed. */
export function emailAuthenticated(v: EmailVerdicts): boolean {
  return (
    v.spf === "PASS" &&
    v.dkim === "PASS" &&
    v.dmarc === "PASS" &&
    v.spam !== "FAIL" &&
    v.virus !== "FAIL"
  );
}

// --- the message (MIME), read without a library ---------------------------------------------------

interface Head {
  headers: Map<string, string>;
  /** How many times each header name appeared. */
  counts: Map<string, number>;
  body: string;
}

/** A part's headers (unfolded, names lower case, the first of each kept) and its body. */
function splitHead(raw: string): Head {
  const text = raw.replace(/\r\n/g, "\n");
  const headers = new Map<string, string>();
  const counts = new Map<string, number>();
  if (text.startsWith("\n")) return { headers, counts, body: text.slice(1) };
  const end = text.indexOf("\n\n");
  const head = end < 0 ? text : text.slice(0, end);
  const body = end < 0 ? "" : text.slice(end + 2);
  let current = "";
  for (const line of head.split("\n")) {
    if (/^[ \t]/.test(line)) {
      if (current) headers.set(current, `${headers.get(current) ?? ""} ${line.trim()}`.trim());
      continue;
    }
    const i = line.indexOf(":");
    if (i <= 0) {
      current = "";
      continue;
    }
    const name = line.slice(0, i).trim().toLowerCase();
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (headers.has(name)) {
      current = "";
      continue;
    }
    headers.set(name, line.slice(i + 1).trim());
    current = name;
  }
  return { headers, counts, body };
}

/** A structured header: its value and its parameters (names lower case, quotes removed). */
function structured(v: string | undefined): { value: string; params: Map<string, string> } {
  const s = v ?? "";
  const semi = s.indexOf(";");
  const value = (semi < 0 ? s : s.slice(0, semi)).trim().toLowerCase();
  const params = new Map<string, string>();
  const re = /;\s*([^=\s;]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/g;
  for (const m of s.matchAll(re)) {
    const name = (m[1] ?? "").toLowerCase();
    if (name && !params.has(name)) params.set(name, (m[2] ?? m[3] ?? "").replace(/\\(.)/g, "$1"));
  }
  return { value, params };
}

/** A multipart body's parts (the preamble and the epilogue left out). */
function multipartParts(body: string, boundary: string): string[] {
  const parts: string[] = [];
  let current: string[] | null = null;
  for (const line of body.split("\n")) {
    const t = line.trimEnd();
    if (t === `--${boundary}--`) {
      if (current) parts.push(current.join("\n"));
      current = null;
      break;
    }
    if (t === `--${boundary}`) {
      if (current) parts.push(current.join("\n"));
      current = [];
      if (parts.length >= MAX_PARTS) break;
      continue;
    }
    if (current) current.push(line);
  }
  if (current && parts.length < MAX_PARTS) parts.push(current.join("\n"));
  return parts;
}

/** A body's bytes after its transfer encoding. */
function bodyBytes(body: string, encoding: string): Buffer {
  const enc = encoding.trim().toLowerCase();
  if (enc === "base64") return Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g, ""), "base64");
  if (enc === "quoted-printable")
    return Buffer.from(
      body
        .replace(/=[ \t]*\n/g, "")
        .replace(/=([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))),
      "latin1",
    );
  return Buffer.from(body, "latin1");
}

/** Bytes in a charset (an unknown one reads as UTF-8). */
function decodeText(bytes: Uint8Array, charset: string | undefined): string {
  try {
    return new TextDecoder(charset || "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** RFC 2047 encoded words (`=?utf-8?B?…?=`) in a header, decoded. */
export function decodeHeaderWords(v: string): string {
  return v
    .replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g, "$1")
    .replace(
      /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g,
      (_, charset: string, kind: string, data: string) =>
        decodeText(
          kind.toUpperCase() === "B"
            ? Buffer.from(data, "base64")
            : bodyBytes(data.replace(/_/g, " "), "quoted-printable"),
          charset,
        ),
    );
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * An HTML part as text: no head, style or script; a blockquote (a quoted reply) left out; line
 * breaks where the blocks end; entities decoded. `quoted` says a blockquote was left out.
 */
export function htmlText(html: string): { text: string; quoted: boolean } {
  let s = html.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(head|style|script|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  let quoted = false;
  for (let i = 0; i < 20; i++) {
    const next = s.replace(
      /<blockquote\b[^>]*>(?:(?!<blockquote\b)[\s\S])*?<\/blockquote\s*>/gi,
      "",
    );
    if (next === s) break;
    quoted = true;
    s = next;
  }
  s = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|table|ul|ol)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e.startsWith("#x") || e.startsWith("#X")) return codePoint(parseInt(e.slice(2), 16), m);
      if (e.startsWith("#")) return codePoint(parseInt(e.slice(1), 10), m);
      return ENTITIES[e.toLowerCase()] ?? m;
    });
  return { text: s, quoted };
}

const codePoint = (n: number, fallback: string): string =>
  Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : fallback;

interface Extracted {
  plain: string | null;
  html: string | null;
  attachments: number;
}

function walk(raw: string, depth: number, out: Extracted): void {
  const { headers, body } = splitHead(raw);
  const type = structured(headers.get("content-type") ?? "text/plain");
  const disposition = structured(headers.get("content-disposition"));
  if (type.value.startsWith("multipart/")) {
    const boundary = type.params.get("boundary");
    if (!boundary || depth >= MAX_DEPTH) return;
    for (const part of multipartParts(body, boundary)) walk(part, depth + 1, out);
    return;
  }
  const isText = type.value === "text/plain" || type.value === "text/html";
  const named = disposition.params.has("filename") || type.params.has("name");
  // Files, images, attached emails, calendar invites: never decoded or read.
  if (!isText || named || disposition.value === "attachment") {
    out.attachments++;
    return;
  }
  const text = decodeText(
    bodyBytes(body, headers.get("content-transfer-encoding") ?? "7bit"),
    type.params.get("charset"),
  );
  if (type.value === "text/plain") out.plain ??= text;
  else out.html ??= text;
}

/** One address in a header value, lower case, or null (none, several, a group, not an address). */
export function singleAddress(v: string | undefined): string | null {
  if (!v) return null;
  const angled = [...v.matchAll(/<([^<>]*)>/g)].map((m) => (m[1] ?? "").trim());
  const candidates = angled.length
    ? angled
    : v
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
  if (candidates.length !== 1) return null;
  const a = (candidates[0] ?? "").toLowerCase();
  return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(a) ? a : null;
}

const MACHINE_SENDER =
  /^(?:mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounces?)(?:[+.-][^@]*)?@/;

/** Whether a machine sent the message (auto-replies, lists, bounces): never answered. */
function machineSent(headers: Map<string, string>, from: string | null, type: string): boolean {
  const auto = headers.get("auto-submitted")?.trim().toLowerCase();
  const precedence = headers.get("precedence")?.trim().toLowerCase();
  return (
    (auto !== undefined && auto !== "no") ||
    (precedence !== undefined && ["bulk", "junk", "list", "auto_reply"].includes(precedence)) ||
    headers.has("list-id") ||
    headers.has("list-unsubscribe") ||
    headers.has("x-autoreply") ||
    headers.has("x-autorespond") ||
    type === "multipart/report" ||
    (from !== null && MACHINE_SENDER.test(from))
  );
}

/** The parts of the message the rules read. */
function parseMime(
  raw: string,
): Pick<
  ReceivedEmail,
  | "from"
  | "automated"
  | "subject"
  | "locale"
  | "own"
  | "forwarded"
  | "quoted"
  | "htmlOnly"
  | "attachments"
> {
  const { headers, counts } = splitHead(raw);
  const out: Extracted = { plain: null, html: null, attachments: 0 };
  walk(raw, 0, out);
  // Several From headers: refused (DMARC reads one; a second could be the one a client shows).
  const from = (counts.get("from") ?? 0) === 1 ? singleAddress(headers.get("from")) : null;
  const type = structured(headers.get("content-type")).value;
  const html = out.plain === null && out.html !== null ? htmlText(out.html) : null;
  const body = splitEmailText(out.plain ?? html?.text ?? "");
  const language = headers.get("content-language")?.split(",")[0]?.trim();
  return {
    from,
    automated: machineSent(headers, from, type),
    subject: decodeHeaderWords(headers.get("subject") ?? "").trim(),
    ...(language ? { locale: language } : {}),
    own: body.own,
    forwarded: body.forwarded,
    quoted: body.quoted || (html?.quoted ?? false),
    htmlOnly: html !== null,
    attachments: out.attachments,
  };
}

// --- the person's own words -----------------------------------------------------------------------

/** A forwarded message starts here (its text is kept, untrusted). */
const FORWARD_MARKERS: readonly RegExp[] = [
  /^-{2,}\s*forwarded message\s*-{2,}$/i,
  /^begin forwarded message\s*:?$/i,
  /^-{2,}\s*(?:weitergeleitete nachricht|message transféré|mensaje reenviado|пересылаемое сообщение|رسالة (?:معاد توجيهها|محوّلة))\s*-{2,}$/i,
];

/** A quoted reply starts here (everything from it on is cut). */
const QUOTE_MARKERS: readonly RegExp[] = [
  /^on\s.{1,300}\swrote:$/i,
  /^-{2,}\s*original message\s*-{2,}$/i,
  /^.{1,300}\s(?:написал|написала|написал\(а\)):$/i,
  /^.{1,300}كتب:$/,
  /^le\s.{1,300}\sa écrit\s?:$/i,
  /^am\s.{1,300}\sschrieb\s?.{0,300}:$/i,
  /^el\s.{1,300}\sescribió:$/i,
  /^_{10,}$/,
];

function quoteStartsAt(lines: readonly string[], i: number): boolean {
  const t = (lines[i] ?? "").trim();
  if (!t) return false;
  if (QUOTE_MARKERS.some((r) => r.test(t))) return true;
  // "On Mon, 30 Nov 2026 at 10:00, Maya <maya@…>" + "wrote:" wrapped over two lines.
  const two = `${t} ${(lines[i + 1] ?? "").trim()}`;
  if (/^on\s/i.test(t) && QUOTE_MARKERS.some((r) => r.test(two))) return true;
  // Outlook's block: "From: …" then "Sent:" / "Date:" within the next lines.
  if (/^from:\s/i.test(t))
    return lines.slice(i + 1, i + 5).some((l) => /^(?:sent|date):\s/i.test(l.trim()));
  return false;
}

const tidy = (s: string): string =>
  s
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/**
 * The text of an email split into the person's own words (before the first quoted reply or
 * forward, without `>` lines or the signature), a forwarded message's text, and whether a quoted
 * reply was cut.
 */
export function splitEmailText(text: string): { own: string; forwarded: string; quoted: boolean } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let cut = lines.length;
  let kind: "forward" | "quote" | null = null;
  for (let i = 0; i < lines.length; i++) {
    const t = (lines[i] ?? "").trim();
    if (FORWARD_MARKERS.some((r) => r.test(t))) {
      cut = i;
      kind = "forward";
      break;
    }
    if (quoteStartsAt(lines, i)) {
      cut = i;
      kind = "quote";
      break;
    }
  }
  const head = lines.slice(0, cut);
  const signature = head.findIndex((l) => l === "-- " || l === "--");
  const mine = signature >= 0 ? head.slice(0, signature) : head;
  const inline = mine.some((l) => /^\s*>/.test(l));
  return {
    own: tidy(mine.filter((l) => !/^\s*>/.test(l)).join("\n")),
    forwarded:
      kind === "forward"
        ? tidy(
            lines
              .slice(cut + 1)
              .map((l) => l.replace(/^\s*>\s?/, ""))
              .join("\n"),
          )
        : "",
    quoted: kind === "quote" || inline,
  };
}

/** A subject without its reply and forward prefixes. */
export function cleanSubject(subject: string): string {
  let s = subject.trim();
  for (let i = 0; i < 10; i++) {
    const next = s.replace(
      /^(?:re|fw|fwd|aw|wg|tr|rv|sv|antw|ответ|رد)\s*(?:\[\d+\])?\s*:\s*/i,
      "",
    );
    if (next === s) break;
    s = next.trim();
  }
  return s;
}

/** Cut on a whole character. */
const cutTo = (s: string, max: number): string => {
  const chars = [...s];
  return chars.length > max ? chars.slice(0, max).join("") : s;
};

/**
 * The question an email asks the brain, or null when it asks nothing: the person's own words (the
 * subject only when the body is empty), a forwarded message after them (untrusted), cut to
 * `EMAIL_MAX_QUESTION`. Content someone else may have written marks the turn: a forward
 * (`inbound_forwarded` and `email_body`) or text read out of HTML (`email_body`).
 */
export function emailQuestion(
  e: Pick<ReceivedEmail, "own" | "forwarded" | "subject" | "htmlOnly">,
): { text: string; untrusted: UntrustedSource[] } | null {
  const own = e.own.trim();
  const forwarded = e.forwarded.trim();
  const subject = cleanSubject(e.subject);
  const lead = own || (forwarded ? "" : subject);
  const text = [lead, forwarded].filter(Boolean).join("\n\n").trim();
  if (!text) return null;
  const untrusted = new Set<UntrustedSource>();
  if (forwarded) {
    untrusted.add("inbound_forwarded");
    untrusted.add("email_body");
  }
  if (e.htmlOnly) untrusted.add("email_body");
  return { text: cutTo(text, EMAIL_MAX_QUESTION), untrusted: [...untrusted] };
}

// --- the adapter ----------------------------------------------------------------------------------

/**
 * What the adapter renders, in order. Joined into one email by `emailReplyProps`: the agent's text
 * and blocks become the answer through the channel kit; a server line goes as it is; drawn
 * approval controls go as the ACA-2724 email form drew them (the preview and three links).
 */
export type EmailPiece =
  | { kind: "text"; text: string }
  | { kind: "blocks"; blocks: readonly ChannelBlock[] }
  | { kind: "line"; text: string }
  | { kind: "approval"; email: ApprovalEmail };

const askLines = (part: ReplyPart): string =>
  [part.question ?? "", ...(part.options ?? []).map((o) => `- ${o.label}`)]
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");

/** One reply part as email pieces, in a reader's language. */
export function emailPieces(part: ReplyPart, locale?: string): EmailPiece[] {
  switch (part.t) {
    case "delta":
      return part.text ? [{ kind: "text", text: part.text }] : [];
    case "blocks":
      return part.blocks?.length ? [{ kind: "blocks", blocks: part.blocks }] : [];
    case "ask": {
      const text = askLines(part);
      return text ? [{ kind: "line", text }] : [];
    }
    case "approval":
      // Without drawn controls the write is approved in the app, never by a reply here.
      return [{ kind: "line", text: approvalWords(locale).inApp }];
    case "ui":
      return [{ kind: "line", text: CHANNEL_COPY[formLocale(locale)].openApp }];
    case "error":
      return part.message ? [{ kind: "line", text: part.message }] : [];
    default:
      return [];
  }
}

/** The ACA-2724 controls issued for one approval as email pieces. */
export function controlPieces(issued: IssueResult, locale?: string): EmailPiece[] {
  if (issued.kind === "controls" && issued.form.channel === "email")
    return [{ kind: "approval", email: issued.form.email }];
  if (issued.kind === "in_app") return [{ kind: "line", text: issued.text }];
  return [{ kind: "line", text: approvalWords(locale).inApp }];
}

export const emailAdapter: ChannelAdapter<ReceivedEmail, EmailPiece> = {
  channel: "email",
  sender: (e) => e.from,
  parse(e): InboundMessage | null {
    if (!e.from) return null;
    const q = emailQuestion(e);
    if (!q) return null;
    // Only ever a question: a reply email never approves, presses or answers an ask.
    return {
      kind: "ask",
      protocol: 2,
      text: q.text,
      ...(e.locale ? { locale: e.locale } : {}),
      ...(q.untrusted.length ? { untrusted: q.untrusted } : {}),
    };
  },
  render: (part, raw) => emailPieces(part, raw?.locale),
  renderControls: (issued, raw) => controlPieces(issued, raw?.locale),
};

// --- the reply email ------------------------------------------------------------------------------

/**
 * Outcomes whose text is only the brain's own line (STOP / UNLINK, the linking reply with its
 * sign-in link, "linked"): no agent ran, so there are no model words to check.
 */
const SERVER_LINES: ReadonlySet<TurnOutcomeWord> = new Set(["control", "unlinked", "linked"]);

/** The words the email channel adds of its own. */
const EMAIL_WORDS: Readonly<Record<ReplyLocale, { attachments: string }>> = {
  en: { attachments: "Attachments aren't read: only the text you write reaches the Assistant." },
  ar: { attachments: "لا تُقرأ المرفقات: لا يصل إلى المساعد إلا النص الذي تكتبه." },
  ru: { attachments: "Вложения не читаются: ассистент получает только текст вашего письма." },
};

/** The first https link in a server line (the sign-in or step-up link): the email's button. */
const serverLink = (text: string): string | null => /https:\/\/[^\s<>"]+/.exec(text)?.[0] ?? null;

export interface EmailReplyOptions {
  locale?: string | null;
  /** The academy frame (Academorix when none). */
  academy?: Academy | null;
  /** Where the email's button goes when no server line carries a link (the console). */
  openUrl: string;
  /** The email had attachments: the reply says they were not read. */
  attachmentsIgnored?: boolean;
}

/**
 * The reply email for one answered message (the brand email kit's "assistant-answer"), or null
 * when there is nothing to say. The agent's text and blocks between two server lines are one
 * answer: checked over the model's words, then drawn by the channel kit (its reply ids left out:
 * nothing to press in an email). On an outcome whose text is the server's own, it goes as it is.
 */
export function emailReplyProps(
  reply: Pick<ChannelReply<EmailPiece>, "outcome" | "out">,
  opts: EmailReplyOptions,
): AssistantAnswerEmailProps | null {
  const server = SERVER_LINES.has(reply.outcome);
  const locale = channelLocale(opts.locale);
  const notices: string[] = [];
  const paragraphs: string[] = [];
  const facts: { label: string; value: string }[] = [];
  const lists: { title: string; rows: { title: string; description: string | null }[] }[] = [];
  const actions: { label: string; url: string }[] = [];
  const closing: string[] = [];
  let openUrl: string | null = null;
  let text = "";
  let blocks: ChannelBlock[] = [];
  const line = (t: string) => {
    const s = t.trim();
    if (!s) return;
    paragraphs.push(s);
    openUrl ??= serverLink(s);
  };
  const flush = () => {
    if (!text.trim() && !blocks.length) return;
    if (server) line(text);
    else {
      const answer = { text, blocks };
      const sent = heldReasons(answer).length ? channelHeldAnswer(opts.locale) : answer;
      const form = channelForm("email", sent, { locale: opts.locale });
      if (form.channel === "email") {
        notices.push(...form.email.notices);
        paragraphs.push(...form.email.paragraphs);
        facts.push(...form.email.facts);
        lists.push(
          ...form.email.lists.map((l) => ({
            title: l.title,
            rows: l.rows.map((r) => ({ title: r.title, description: r.description })),
          })),
        );
        closing.push(...form.email.closing);
      }
    }
    text = "";
    blocks = [];
  };
  for (const p of reply.out) {
    if (p.kind === "text") text += p.text;
    else if (p.kind === "blocks") blocks = [...blocks, ...p.blocks];
    else {
      flush();
      if (p.kind === "line") line(p.text);
      else {
        paragraphs.push(
          ...[p.email.title, ...p.email.lines, p.email.amount ?? "", p.email.intro].filter(Boolean),
        );
        actions.push(...p.email.links.map((l) => ({ label: l.label, url: l.url })));
      }
    }
  }
  flush();
  if (!paragraphs.length && !facts.length && !lists.length && !actions.length) return null;
  if (opts.attachmentsIgnored) notices.push(EMAIL_WORDS[locale].attachments);
  return {
    academy: opts.academy ?? { name: "Academorix" },
    notices,
    paragraphs,
    facts,
    lists,
    actions,
    closing,
    openUrl: openUrl ?? opts.openUrl,
    preferencesUrl: null,
    locale: emailLocale(formLocale(opts.locale)),
  };
}

// --- one received email ---------------------------------------------------------------------------

/** What the inbound handler needs (channels/email.ts; fakes in tests). */
export interface EmailInboundDeps {
  /** The assistant's inbound address, or null when the email channel isn't set up here. */
  address(): string | null;
  /** Record SES's message id once; false when it was already seen. Throwing processes nothing. */
  firstSighting(messageId: string): Promise<boolean>;
  now(): number;
  /** The brain (channels/brain.ts `runChannelMessage` with the adapter and the linking ports). */
  run(email: ReceivedEmail): Promise<ChannelReply<EmailPiece>>;
  /** Send one reply email; false when it wasn't sent. */
  send(to: string, email: AssistantAnswerEmailProps, idempotencyKey: string): Promise<boolean>;
  /** The console's origin (the email's button when no server line carries a link). */
  openUrl(): string;
}

export type EmailInboundOutcome =
  | "not_configured"
  | "not_an_email"
  | "not_addressed"
  | "unauthenticated"
  | "no_sender"
  | "automated"
  | "stale"
  | "duplicate"
  | TurnOutcomeWord;

export interface EmailInboundResult {
  outcome: EmailInboundOutcome;
  /** Reply emails sent (0 or 1). */
  sent: number;
}

/** One SES "Received" notification, answered as the rules above say. */
export async function handleEmailInbound(
  deps: EmailInboundDeps,
  req: { message: string },
): Promise<EmailInboundResult> {
  const done = (outcome: EmailInboundOutcome, sent = 0): EmailInboundResult => ({ outcome, sent });
  const address = deps.address()?.trim().toLowerCase() ?? "";
  if (!address) return done("not_configured");
  const email = readSesReceived(req.message);
  if (!email) return done("not_an_email");
  if (!email.recipients.includes(address)) return done("not_addressed");
  // Never answer mail whose sender isn't proven: no backscatter to a forged address.
  if (!emailAuthenticated(email.verdicts)) return done("unauthenticated");
  if (!email.from) return done("no_sender");
  if (email.automated || email.from === address) return done("automated");
  if (replayVerdict(`em:${email.messageId}`, email.receivedAt, new Set(), deps.now()) !== "accept")
    return done("stale");
  const first = await deps.firstSighting(email.messageId).catch(() => false);
  if (!first) return done("duplicate");
  const reply = await deps.run(email);
  const props = emailReplyProps(reply, {
    locale: email.locale,
    openUrl: deps.openUrl(),
    attachmentsIgnored: email.attachments > 0,
  });
  if (!props) return done(reply.outcome);
  const sent = await deps
    .send(email.from, props, `assistant-email:${email.messageId}`)
    .catch(() => false);
  return done(reply.outcome, sent ? 1 : 0);
}

// --- a decision on the signed-in page ---------------------------------------------------------------

/** The linked person an email address belongs to (channels/link.ts `resolveLinkedSender`). */
export interface EmailPerson {
  tenantId: string;
  userId: string;
  caller: LinkedCaller;
  /** The token of the person's own paused question's approval, or null when nothing waits. */
  pendingToken(turnId: string): Promise<string | null>;
}

/** The decision as `assistant-approval-decided` carries it (ids only). */
export interface EmailDecision {
  tenantId: string;
  userId: string;
  channel: string;
  setId: string;
  turnId: string;
  outcome: "approved" | "change" | "cancelled";
}

export interface EmailDecisionDeps {
  /** The address and language the controls were mailed to, taken once (null: none kept). */
  takeReplyTo(d: EmailDecision): Promise<{ address: string; locale: ReplyLocale } | null>;
  /** The live, verified email link's person for an address, or null. */
  person(address: string): Promise<EmailPerson | null>;
  send(to: string, email: AssistantAnswerEmailProps, idempotencyKey: string): Promise<boolean>;
  openUrl(): string;
  record?(r: TurnRecord): void;
}

export type EmailDecisionOutcome = "not_email" | "no_reply_to" | "not_linked" | TurnOutcomeWord;

/**
 * One press on the signed-in page, for a question that was asked by email: the question resumes as
 * the linked person and the outcome is mailed to the address the controls went to. The decision's
 * academy and person must be the link's; the gate is asked again; Approve runs in the write session,
 * which needs a step-up in the last ten minutes (else the step-up line is sent and nothing is
 * written); Change and Cancel resume as a decline.
 */
export async function handleEmailDecision(
  deps: EmailDecisionDeps,
  d: EmailDecision,
  signal: AbortSignal = new AbortController().signal,
): Promise<{ outcome: EmailDecisionOutcome; sent: number }> {
  if (d.channel !== "email") return { outcome: "not_email", sent: 0 };
  const to = await deps.takeReplyTo(d).catch(() => null);
  if (!to) return { outcome: "no_reply_to", sent: 0 };
  const p = await deps.person(to.address).catch(() => null);
  if (!p || p.tenantId !== d.tenantId || p.userId !== d.userId)
    return { outcome: "not_linked", sent: 0 };
  const parts: ReplyPart[] = [];
  const emit = async (part: ReplyPart) => {
    parts.push(part);
  };
  const say = (code: string, message: string) => parts.push({ t: "error", code, message });
  const settle = async (outcome: TurnOutcomeWord) => {
    deps.record?.({ channel: "email", outcome });
    const out: EmailPiece[] = [];
    for (const part of parts) out.push(...(await piecesFor(part, p.caller, to)));
    const props = emailReplyProps({ outcome, out }, { locale: to.locale, openUrl: deps.openUrl() });
    if (!props) return { outcome, sent: 0 };
    const sent = await deps
      .send(to.address, props, `assistant-email-decision:${d.setId}`)
      .catch(() => false);
    return { outcome, sent: sent ? 1 : 0 };
  };
  const gate = await p.caller.gate();
  if (!gate.allowed) {
    say(gate.code, gate.message);
    return settle("refused");
  }
  const token = await p.pendingToken(d.turnId).catch(() => null);
  if (!token) {
    say(APPROVAL_NOT_OPEN_CODE, APPROVAL_NOT_OPEN);
    return settle("refused");
  }
  if (d.outcome === "approved") {
    const before = p.caller.stepUp ? await p.caller.stepUp("write", to.locale) : null;
    if (before !== null) {
      say(STEP_UP_REQUIRED_CODE, before);
      return settle("step_up");
    }
    const writer = p.caller.forWrite ? await p.caller.forWrite(token) : p.caller;
    if (!writer) {
      say(WRITE_SESSION_UNAVAILABLE_CODE, WRITE_SESSION_UNAVAILABLE);
      return settle("refused");
    }
    await writer.session(emit).resume({ t: "approve", turnId: d.turnId, token }, signal);
  } else await p.caller.session(emit).resume({ t: "deny", turnId: d.turnId, token }, signal);
  const last = [...parts]
    .reverse()
    .map(partOutcome)
    .find((o) => o !== null);
  return settle(last ?? "answered");
}

/** One reply part of a resumed question as email pieces (a new approval drawn as links again). */
async function piecesFor(
  part: ReplyPart,
  caller: LinkedCaller,
  to: { address: string; locale: ReplyLocale },
): Promise<EmailPiece[]> {
  const req: ApprovalRequest | null = approvalRequestOf(part);
  if (req && caller.controls)
    return controlPieces(await caller.controls.issue(req, to.address, to.locale), to.locale);
  return emailPieces(part, to.locale);
}

// --- a fake sender for tests ------------------------------------------------------------------------

/** A sender that sends nowhere and keeps what it was asked to send (tests and local runs). */
export function fakeAssistantMailer(): {
  sent: { to: string; email: AssistantAnswerEmailProps; key: string }[];
  send(to: string, email: AssistantAnswerEmailProps, key: string): Promise<boolean>;
} {
  const sent: { to: string; email: AssistantAnswerEmailProps; key: string }[] = [];
  return {
    sent,
    async send(to, email, key) {
      sent.push({ to, email, key });
      return true;
    },
  };
}
