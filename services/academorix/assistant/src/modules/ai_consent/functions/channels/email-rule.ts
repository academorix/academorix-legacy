import { createHash } from "node:crypto";

import {
  CHANNEL_COPY,
  channelForm,
  channelHeldAnswer,
  channelLocale as formLocale,
  type ChannelBlock,
} from "@academorix/domain";
import { emailLocale, type Academy, type AssistantAnswerEmailProps } from "@academorix/emails";

import { approvalWords } from "../approvals/words";
import { replayVerdict } from "../security/channel-rules";
import {
  channelLocale,
  type ChannelAdapter,
  type InboundMessage,
  type ReplyPart,
  type UntrustedSource,
} from "./adapter";
import type { ChannelReply, LinkedCaller, TurnOutcomeWord, TurnRecord } from "./brain";
import { evaluateDmarc, normalDomain, type TxtLookup } from "./dmarc";
import { heldReasons } from "./fallback";
import type { ReplyLocale } from "./link-rule";
import { meterReply } from "./send-rule";

/*
 * ACA-2738 — the Academorix Assistant by email. Pure: no Encore import (the poll the cron runs, the
 * cache, the object store and the sender are channels/email.ts and channels/mail-store.ts).
 *
 * ACA-3137 (CTO ruling 2 Dec, FIG-88): inbound mail stays in the configured self-host region. SES
 * Mail Manager in that region receives mail for the assistant's address (an OPEN ingress point whose
 * traffic policy denies every recipient but that address), and its rule set's ONE action writes the
 * raw message to a private, SSE-KMS bucket in the same region, only when Mail Manager's SPF and DKIM
 * verdicts are PASS (infra/selfhost/src/mail-ingress.ts). The app polls that prefix every minute
 * (`pollStoredEmails`), reads each object once and deletes it after the parse, whatever the outcome.
 * The SES receipt rule / SNS path is gone. Here, one stored email at a time (`handleEmailInbound`),
 * in this order:
 *   1. the channel is configured (`email.assistantInbound`; "" = off, nothing is read);
 *   2. it is a stored message (`readStoredEmail`) under the rule's prefix, i.e. addressed to the
 *      assistant's address;
 *   3. the verdicts: SPF, DKIM and DMARC must PASS (DMARC is what ties a passing SPF or DKIM
 *      domain to the From address the link is checked against: without it anyone with a domain of
 *      their own could sign mail "from" a linked address), and spam and virus must not FAIL. An
 *      unauthenticated email is never answered (no backscatter to a forged address). Mail Manager
 *      gives SPF and DKIM only (`mailManagerVerdicts`); it has no DMARC pass result, so DMARC is
 *      COMPUTED IN THE APP (ACA-3137, CTO ruling 3 Dec, channels/dmarc.ts `evaluateDmarc`): the
 *      SPF MAIL FROM domain (the trusted Return-Path) or every DKIM d= domain aligned with the From
 *      domain per the `_dmarc` TXT record (organisational-domain fallback, relaxed / strict per
 *      aspf / adkim), failing closed on no record and on any DNS error or timeout. No paid scan
 *      add-on: the scan requirement is met by the ATTACHMENTS-NOT-PROCESSED rule (below), so the
 *      virus verdict reads `NOT_PROCESSED`;
 *   4. exactly one From address, not the assistant's own and not a machine (Auto-Submitted,
 *      Precedence, list headers, a delivery report, mailer-daemon / no-reply): no mail loops;
 *   5. fresh (five minutes since Mail Manager stored it, `replayVerdict`) and once (the object's
 *      id, recorded by the caller; a record that can't be made processes nothing);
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
 * model. A reply email never approves: the adapter only ever hands the brain a question, never an
 * approval, a press or an answer to an ask.
 *
 * ATTACHMENTS: NOT PROCESSED (ACA-3137, the scan rule). An attachment (a named part, a
 * `Content-Disposition: attachment`, any part that isn't text/plain or text/html, an attached
 * message/rfc822 email, an image) is COUNTED and nothing else: its body is never transfer-decoded,
 * charset-decoded, parsed, opened, stored, logged or handed to the brain, the model, an audit, a
 * metric or any provider (`walk` returns before touching it; `ReceivedEmail` carries only the
 * count, and the reply says attachments weren't read). The raw object is held in memory for the one
 * parse and deleted from the bucket right after it. So there is no file for a virus or spam scan to
 * protect, and the gate's scan requirement is satisfied by this rule (`ATTACHMENTS_NOT_PROCESSED`),
 * with no paid Mail Manager add-on. The only body used is the text above, after the existing cuts.
 *
 * ACA-2738, email is strict (CTO ruling 4, 30 Nov). Email never gets write tools, whatever DMARC
 * says: every email body is untrusted (`email_body` on every question here, and the server marks
 * every email turn so again, security/turn-sources.ts `chatTurnSources`), so the agent is offered
 * no write and a write the model forces is refused as a tool it was not offered. The linked person
 * on email is read-only (`emailReadOnlyCaller`: no write session, no press, no approval controls),
 * and identity never issues a write session for an email grant (channels/write-grant-rule.ts).
 * Approvals happen in the app only: an approval part becomes the "approve it in the app" line, no
 * link in an email approves, changes or cancels (approvals/redeem.ts refuses an email press before
 * reading anything, and the page an old link opens only says to approve in the app), and a decision
 * published for email resumes nothing (`handleEmailDecision`). A forwarded message is still marked
 * `inbound_forwarded` as well.
 *
 * Outbound: the agent's answer goes through the channel kit (`channelForm("email")`, children by
 * first name only, guides and drafts stay in the app) after the fallback checks over the model's
 * words (`heldReasons`: a contact detail or a special-category term holds the whole answer back).
 * The server's own lines (the linking reply, STOP, a step-up, a refusal) go as they are; a sign-in
 * link in one becomes the email's button. The subject is the template's own words, never the
 * person's subject, a name or any of the answer. Nothing here logs, stores or audits an address, a
 * subject or a body.
 */

/**
 * The largest stored message read (raw bytes). Mail Manager's traffic policy refuses larger mail
 * (`MAIL_MAX_BYTES` in infra/selfhost/src/config.ts, the same number); a larger object is deleted
 * unread. Only text parts are ever decoded; attachments are counted.
 */
export const EMAIL_MAX_RAW = 10 * 1024 * 1024;

/** The longest question handed to the brain (the rest is cut). */
export const EMAIL_MAX_QUESTION = 4000;

/** How deep multipart parts nest before the rest is left unread, and how many parts are read. */
const MAX_DEPTH = 6;
const MAX_PARTS = 64;

/**
 * Verdict words (`PASS`, `FAIL`, `GRAY`, `PROCESSING_FAILED`, `DISABLED`), or `MISSING`; the virus
 * verdict is `NOT_PROCESSED` for Mail Manager mail (`ATTACHMENTS_NOT_PROCESSED`).
 */
export interface EmailVerdicts {
  spf: string;
  dkim: string;
  dmarc: string;
  spam: string;
  virus: string;
}

/** One email as the rules read it (nothing else of the message is kept). */
export interface ReceivedEmail {
  /** The stored object's id: the dedupe key. */
  messageId: string;
  /** When Mail Manager stored it (epoch ms; NaN when unknown). */
  receivedAt: number;
  /** The recipients Mail Manager's rule matched, lower case. */
  recipients: string[];
  verdicts: EmailVerdicts;
  /** The one From address, lower case, or null (none, several, or not an address). */
  from: string | null;
  /**
   * ACA-3137: the SPF MAIL FROM domain for DMARC: the Return-Path's domain, only when the message
   * has exactly one Return-Path and it is the first header line (prepended by the receiving MTA);
   * else null (aligns nothing).
   */
  spfDomain: string | null;
  /** ACA-3137: every DKIM-Signature's d= domain, lower case ("" for one that can't be read). */
  dkimDomains: string[];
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

/** One raw message as Mail Manager stored it, with what the poll knows about it. */
export interface StoredEmail {
  /** The object key (its last segment, or a hash of the key, is the dedupe id). */
  key: string;
  /** The raw RFC 5322 message. */
  raw: Uint8Array;
  /** When the object was written (epoch ms, S3 LastModified; NaN when unknown). */
  storedAt: number;
  /** The recipients the rule matched: the configured address under the rule's prefix, else none. */
  recipients: string[];
  verdicts: EmailVerdicts;
}

// --- reading a stored message ---------------------------------------------------------------------

/** Every verdict MISSING: what a message with no verdict source gets (fails closed). */
export const NO_VERDICTS: EmailVerdicts = {
  spf: "MISSING",
  dkim: "MISSING",
  dmarc: "MISSING",
  spam: "MISSING",
  virus: "MISSING",
};

/**
 * ACA-3137, the scan rule: the virus verdict of a stored email. Attachments are never processed
 * (counted only, see the file header), so there is nothing a scan would protect; no paid add-on.
 */
export const ATTACHMENTS_NOT_PROCESSED = "NOT_PROCESSED";

/**
 * The verdicts Mail Manager vouches for, from where it stored the object. Its rule writes under
 * `prefix` only when its SPF and DKIM verdicts are PASS (and only its role may write there), so an
 * object under the prefix has SPF and DKIM PASS. Mail Manager has no DMARC pass result (its DMARC
 * condition reads the sender domain's policy, not an aligned pass): DMARC stays MISSING here and is
 * computed in the app (`handleEmailInbound` with `EmailInboundDeps.dmarcLookup`, channels/dmarc.ts).
 * No spam verdict (MISSING, never FAIL); the virus verdict is `ATTACHMENTS_NOT_PROCESSED`. Anything
 * outside the prefix has no verdict at all.
 */
export function mailManagerVerdicts(key: string, prefix: string): EmailVerdicts {
  const p = prefix.replace(/\/+$/, "");
  if (!p || !key.startsWith(`${p}/`)) return { ...NO_VERDICTS };
  return { ...NO_VERDICTS, spf: "PASS", dkim: "PASS", virus: ATTACHMENTS_NOT_PROCESSED };
}

/** The dedupe id of an object: its last key segment when id-shaped, else a hash of the key. */
export function storedEmailId(key: string): string {
  const last = key.split("/").pop() ?? "";
  return /^[A-Za-z0-9._-]{1,200}$/.test(last) && !/^\.+$/.test(last)
    ? last
    : createHash("sha256").update(key).digest("hex").slice(0, 40);
}

/** A stored message as the rules read it, or null (empty, too large, no key). */
export function readStoredEmail(o: StoredEmail): ReceivedEmail | null {
  if (!o.key || o.raw.byteLength === 0 || o.raw.byteLength > EMAIL_MAX_RAW) return null;
  const parsed = parseMime(Buffer.from(o.raw).toString("latin1"));
  return {
    messageId: storedEmailId(o.key),
    receivedAt: o.storedAt,
    recipients: o.recipients.map((r) => r.trim().toLowerCase()),
    verdicts: { ...o.verdicts },
    ...parsed,
  };
}

/**
 * SPF, DKIM and DMARC passed, and neither the spam nor the virus scan failed. For Mail Manager mail
 * DMARC is the in-app verdict (`withDmarc`); spam is MISSING and virus `NOT_PROCESSED` (the
 * attachments-not-processed rule meets the scan requirement), neither of which is FAIL.
 */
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
  /** Every value of each header name, in order (unfolded). */
  all: Map<string, string[]>;
  /** The first header line's name, or null. */
  first: string | null;
  body: string;
}

/** A part's headers (unfolded, names lower case, the first of each kept) and its body. */
function splitHead(raw: string): Head {
  const text = raw.replace(/\r\n/g, "\n");
  const headers = new Map<string, string>();
  const counts = new Map<string, number>();
  const all = new Map<string, string[]>();
  let first: string | null = null;
  if (text.startsWith("\n")) return { headers, counts, all, first, body: text.slice(1) };
  const end = text.indexOf("\n\n");
  const head = end < 0 ? text : text.slice(0, end);
  const body = end < 0 ? "" : text.slice(end + 2);
  let current = "";
  let open: { values: string[]; at: number } | null = null;
  for (const line of head.split("\n")) {
    if (/^[ \t]/.test(line)) {
      if (current) headers.set(current, `${headers.get(current) ?? ""} ${line.trim()}`.trim());
      if (open) open.values[open.at] = `${open.values[open.at] ?? ""} ${line.trim()}`.trim();
      continue;
    }
    const i = line.indexOf(":");
    if (i <= 0) {
      current = "";
      open = null;
      first ??= "";
      continue;
    }
    const name = line.slice(0, i).trim().toLowerCase();
    first ??= name;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    const values = all.get(name) ?? [];
    values.push(line.slice(i + 1).trim());
    all.set(name, values);
    open = { values, at: values.length - 1 };
    if (headers.has(name)) {
      current = "";
      continue;
    }
    headers.set(name, line.slice(i + 1).trim());
    current = name;
  }
  return { headers, counts, all, first, body };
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
  // ATTACHMENTS: NOT PROCESSED (ACA-3137). Files, images, attached emails, calendar invites: counted,
  // and the body is never transfer-decoded, charset-decoded, parsed, kept or handed on.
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

/**
 * ACA-3137: a DKIM-Signature's d= domain, lower case, or "" when it has none, several or an
 * unreadable one (then it aligns nothing: DMARC fails closed).
 */
export function dkimSignatureDomain(v: string): string {
  const ds = v
    .split(";")
    .map((t) => {
      const i = t.indexOf("=");
      return i < 0
        ? null
        : { k: t.slice(0, i).replace(/\s+/g, "").toLowerCase(), v: t.slice(i + 1) };
    })
    .filter((t): t is { k: string; v: string } => t !== null && t.k === "d");
  if (ds.length !== 1) return "";
  return normalDomain((ds[0]?.v ?? "").replace(/\s+/g, "")) ?? "";
}

/**
 * ACA-3137: the SPF MAIL FROM domain, from the Return-Path the receiving MTA prepends: only when
 * there is exactly one Return-Path and it is the message's first header line (a sender's own
 * Return-Path lower down, or a second one, is never trusted); the null sender `<>` has none.
 */
function returnPathDomain(head: Pick<Head, "all" | "first">): string | null {
  const values = head.all.get("return-path") ?? [];
  if (values.length !== 1 || head.first !== "return-path") return null;
  const address = singleAddress(values[0]);
  return address ? normalDomain(address.slice(address.lastIndexOf("@") + 1)) : null;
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
  | "spfDomain"
  | "dkimDomains"
  | "automated"
  | "subject"
  | "locale"
  | "own"
  | "forwarded"
  | "quoted"
  | "htmlOnly"
  | "attachments"
> {
  const head = splitHead(raw);
  const { headers, counts } = head;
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
    spfDomain: returnPathDomain(head),
    dkimDomains: (head.all.get("dkim-signature") ?? []).map(dkimSignatureDomain),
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
 * subject only when the body is empty), a forwarded message after them, cut to `EMAIL_MAX_QUESTION`.
 * ACA-2738: every email body is untrusted (`email_body`), DMARC or not, so an email turn is never
 * offered a write tool; a forward is `inbound_forwarded` as well.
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
  const untrusted: UntrustedSource[] = forwarded
    ? ["inbound_forwarded", "email_body"]
    : ["email_body"];
  return { text: cutTo(text, EMAIL_MAX_QUESTION), untrusted };
}

// --- the adapter ----------------------------------------------------------------------------------

/**
 * What the adapter renders, in order. Joined into one email by `emailReplyProps`: the agent's text
 * and blocks become the answer through the channel kit; a server line goes as it is. ACA-2738: there
 * are no approval controls in an email (an approval is the "approve it in the app" line).
 */
export type EmailPiece =
  | { kind: "text"; text: string }
  | { kind: "blocks"; blocks: readonly ChannelBlock[] }
  | { kind: "line"; text: string };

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
      // ACA-2738: a write is approved in the app only, never by a reply or a link here.
      return [{ kind: "line", text: approvalWords(locale).inApp }];
    case "ui":
      return [{ kind: "line", text: CHANNEL_COPY[formLocale(locale)].openApp }];
    case "error":
      return part.message ? [{ kind: "line", text: part.message }] : [];
    default:
      return [];
  }
}

export const emailAdapter: ChannelAdapter<ReceivedEmail, EmailPiece> = {
  channel: "email",
  sender: (e) => e.from,
  parse(e): InboundMessage | null {
    if (!e.from) return null;
    const q = emailQuestion(e);
    if (!q) return null;
    // Only ever a question, and always untrusted (ACA-2738): a reply email never approves,
    // presses or answers an ask, and its turn is never offered a write.
    return {
      kind: "ask",
      protocol: 2,
      text: q.text,
      ...(e.locale ? { locale: e.locale } : {}),
      untrusted: q.untrusted,
    };
  },
  render: (part, raw) => emailPieces(part, raw?.locale),
  // ACA-2738: no `renderControls`: an email never carries approval controls.
};

/**
 * ACA-2738: the linked person as the email channel sees them, read-only whatever the link and the
 * sender's DMARC: no write session (`forWrite` is null, so a resumed approval runs nothing), no
 * press recorded from email, and no approval controls (an approval is the in-app line).
 */
export function emailReadOnlyCaller(caller: LinkedCaller): LinkedCaller {
  const read: LinkedCaller = {
    ...caller,
    press: async () => false,
    forWrite: async () => null,
  };
  delete read.controls;
  return read;
}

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

/**
 * The first link in a server line (the sign-in or step-up link): the email's button. https in every
 * deployed environment; a local one serves the sign-in host over http, and its button must still lead there.
 */
const serverLink = (text: string): string | null => /https?:\/\/[^\s<>"]+/.exec(text)?.[0] ?? null;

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
      line(p.text);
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
  /** Record the stored email's id once; false when it was already seen. Throwing processes nothing. */
  firstSighting(messageId: string): Promise<boolean>;
  /**
   * ACA-3137: the DNS TXT lookup DMARC is computed with in the app (live: channels/dmarc.ts
   * `dnsTxtLookup`; a fake in tests). When this port is wired (always, live) the in-app verdict
   * REPLACES whatever DMARC word the stored email carried, and null means no lookup here: MISSING
   * (fail closed). Left out only by unit tests of the other rules, which then use the given words.
   */
  dmarcLookup?(): TxtLookup | null;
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

/**
 * ACA-3137: the email's verdicts with DMARC computed in the app (channels/dmarc.ts `evaluateDmarc`
 * over Mail Manager's SPF + DKIM, the trusted Return-Path domain and every DKIM d=, and the From
 * domain's `_dmarc` record). `lookup` undefined = the given words (unit tests of the other rules);
 * null = no lookup here (MISSING). Never throws: an error is PROCESSING_FAILED (fail closed).
 */
export async function withDmarc(
  email: Pick<ReceivedEmail, "verdicts" | "from" | "spfDomain" | "dkimDomains">,
  lookup: TxtLookup | null | undefined,
): Promise<EmailVerdicts> {
  if (lookup === undefined) return { ...email.verdicts };
  const fromDomain = email.from ? email.from.slice(email.from.lastIndexOf("@") + 1) : null;
  const dmarc = await evaluateDmarc(
    {
      fromDomain,
      spf: email.verdicts.spf,
      spfDomain: email.spfDomain,
      dkim: email.verdicts.dkim,
      dkimDomains: email.dkimDomains,
    },
    lookup,
  ).catch(() => ({ result: "PROCESSING_FAILED" as const }));
  return { ...email.verdicts, dmarc: dmarc.result };
}

/** One stored email, answered as the rules above say. */
export async function handleEmailInbound(
  deps: EmailInboundDeps,
  req: { email: StoredEmail | null },
): Promise<EmailInboundResult> {
  const done = (outcome: EmailInboundOutcome, sent = 0): EmailInboundResult => ({ outcome, sent });
  const address = deps.address()?.trim().toLowerCase() ?? "";
  if (!address) return done("not_configured");
  const email = req.email ? readStoredEmail(req.email) : null;
  if (!email) return done("not_an_email");
  if (!email.recipients.includes(address)) return done("not_addressed");
  // Never answer mail whose sender isn't proven: no backscatter to a forged address. DMARC is
  // computed here, in the app (ACA-3137), whenever the lookup port is wired (always, live).
  const verdicts = await withDmarc(email, deps.dmarcLookup ? deps.dmarcLookup() : undefined);
  if (!emailAuthenticated(verdicts)) return done("unauthenticated");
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
  const key = `assistant-email:${email.messageId}`;
  const sent = await deps.send(email.from, props, key).catch(() => false);
  // ACA-2751: the reply email (the provider's per-message price), recorded as the linked person, once per
  // received email (the send's idempotency key is the record's id).
  if (sent) await meterReply(reply, 1, key);
  return done(reply.outcome, sent ? 1 : 0);
}

// --- the poll over the inbound-mail bucket (ACA-3137) ----------------------------------------------

/** One object as the store lists it (key, bytes, LastModified epoch ms). */
export interface StoredObjectRef {
  key: string;
  size: number;
  lastModified: number;
}

/** The private bucket Mail Manager writes to (channels/mail-store.ts live; a fake in tests). */
export interface MailStore {
  /** Objects under the rule's prefix, oldest first or in any order (at most `max`). */
  list(prefix: string, max: number): Promise<StoredObjectRef[]>;
  /** The object's bytes, or null when it is gone. */
  get(key: string): Promise<Uint8Array | null>;
  /** Delete the object (a missing one is no error). */
  remove(key: string): Promise<void>;
}

/** What the poll needs (channels/email.ts; fakes in tests). */
export interface MailPollDeps {
  /** The rule set's S3 prefix ("" = off). */
  prefix(): string;
  /** The store, or null when the bucket isn't configured here (off). */
  store(): MailStore | null;
  /** The inbound handler's dependencies (the address among them). */
  inbound: EmailInboundDeps;
  /** Value-free log: an event word and counts / outcome words only, never a key, address or text. */
  log(event: string, fields: Record<string, number | string>): void;
}

/** What one poll did (counts and outcome words only). */
export interface MailPollResult {
  /** Objects read and handled. */
  read: number;
  /** Objects deleted (every handled one, and every one over the size cap). */
  deleted: number;
  outcomes: Record<string, number>;
}

/** The most objects one poll handles (the cron runs every minute). */
export const MAIL_POLL_MAX = 20;

/**
 * One poll of the inbound-mail bucket: each stored email under the prefix is read once, handled
 * (`handleEmailInbound`, verdicts from `mailManagerVerdicts` plus the in-app DMARC) and then
 * DELETED, whatever the outcome (answered, refused, failed). An object over `EMAIL_MAX_RAW` is
 * deleted unread. An object that can't be read is left for the next poll; the bucket's lifecycle
 * rule removes anything left after a day. Nothing is logged but counts and outcome words.
 */
export async function pollStoredEmails(
  deps: MailPollDeps,
  max = MAIL_POLL_MAX,
): Promise<MailPollResult> {
  const result: MailPollResult = { read: 0, deleted: 0, outcomes: {} };
  const count = (o: string) => {
    result.outcomes[o] = (result.outcomes[o] ?? 0) + 1;
  };
  const address = deps.inbound.address()?.trim().toLowerCase() ?? "";
  const prefix = deps.prefix().replace(/\/+$/, "");
  const store = deps.store();
  if (!address || !prefix || !store) {
    count("not_configured");
    return result;
  }
  let refs: StoredObjectRef[];
  try {
    refs = await store.list(`${prefix}/`, max);
  } catch {
    deps.log("assistant email poll: list failed", { stage: "list" });
    count("list_failed");
    return result;
  }
  const remove = async (key: string) => {
    try {
      await store.remove(key);
      result.deleted++;
    } catch {
      count("delete_failed");
    }
  };
  for (const ref of refs.filter((r) => r.key.startsWith(`${prefix}/`)).slice(0, max)) {
    if (ref.size > EMAIL_MAX_RAW) {
      count("too_large");
      await remove(ref.key);
      continue;
    }
    let raw: Uint8Array | null;
    try {
      raw = await store.get(ref.key);
    } catch {
      count("unreadable");
      continue;
    }
    if (!raw) continue;
    result.read++;
    try {
      const r = await handleEmailInbound(deps.inbound, {
        email: {
          key: ref.key,
          raw,
          storedAt: ref.lastModified,
          recipients: [address],
          verdicts: mailManagerVerdicts(ref.key, prefix),
        },
      });
      count(r.outcome);
    } catch {
      count("failed");
    } finally {
      // Deleted after the parse, whatever happened: the raw message is never kept.
      await remove(ref.key);
    }
  }
  if (result.read || result.deleted || Object.keys(result.outcomes).length)
    deps.log("assistant email poll", {
      read: result.read,
      deleted: result.deleted,
      ...result.outcomes,
    });
  return result;
}

// --- a decision published for email ------------------------------------------------------------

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
  record?(r: TurnRecord): void;
}

export type EmailDecisionOutcome = "not_email" | "refused";

/**
 * ACA-2738: a decision published for a question asked by email resumes nothing. Since the strict
 * rule no email press is ever redeemed (approvals/redeem.ts), so none should be published; if one
 * is (an old message, a replay, a forged event), it is refused here too: no gate, no step-up, no
 * write session, no decline, no email. Approvals happen in the app only.
 */
export async function handleEmailDecision(
  deps: EmailDecisionDeps,
  d: EmailDecision,
): Promise<{ outcome: EmailDecisionOutcome; sent: number }> {
  if (d.channel !== "email") return { outcome: "not_email", sent: 0 };
  deps.record?.({ channel: "email", outcome: "refused" });
  return { outcome: "refused", sent: 0 };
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
