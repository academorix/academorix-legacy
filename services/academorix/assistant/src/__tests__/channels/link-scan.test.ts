import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * ACA-2718 threat test (source scan): the channel number or address is never logged, never sent to
 * analytics, never put in a notification, and the audit records ids only. The sender id reaches
 * these files only as an argument; it is hashed (`senderHash`) or cut to a four-character hint
 * (`senderHint`) before anything is stored, and nothing here writes it anywhere else.
 */

/** The channel adapters live in the consent module; this test sits in __tests__/channels. */
const CHANNELS = join(__dirname, "../../modules/ai_consent/functions/channels");
const read = (f: string) => readFileSync(join(CHANNELS, f), "utf8");

const LINK_FILES = [
  "link.ts",
  "link-rule.ts",
  "link-pending.ts",
  "link-routes.ts",
  "chat-start-rule.ts",
];
const CHANNEL_FILES = [...LINK_FILES, "brain.ts", "ports.ts", "turn-log.ts", "adapter.ts"];

/** Every call of `name(` with its balanced argument text. */
function calls(src: string, name: RegExp): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(name)) {
    let i = (m.index ?? 0) + m[0].length;
    let depth = 1;
    const start = i;
    while (i < src.length && depth > 0) {
      const ch = src[i];
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      i++;
    }
    out.push(src.slice(start, i - 1));
  }
  return out;
}

const SECRET_WORDS = /senderId|phone|senderHint|\bhint\b|\bcode\b|\btoken\b|address|number/i;

describe("the channel number is never logged, sent to analytics or notified (source scan)", () => {
  it("the linking files have no logger and no console", () => {
    for (const f of LINK_FILES) {
      const src = read(f);
      expect({ f, log: src.includes("encore.dev/log") }).toEqual({ f, log: false });
      expect({ f, console: /\bconsole\./.test(src) }).toEqual({ f, console: false });
    }
  });

  it("the one turn log line carries the channel word and the outcome word only", () => {
    const src = read("turn-log.ts");
    const lines = calls(src, /logInfo\(/g);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("channel: r.channel, outcome: r.outcome");
    expect(lines[0]).not.toMatch(SECRET_WORDS);
  });

  it("the consent side's log lines name a tenant and an error message only", () => {
    const src = read("../consent-channels.ts");
    const lines = calls(src, /log(?:Error|Info|Warn)\(/g);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).not.toMatch(/senderId|senderHash|phone|hint|code\b/i);
  });

  it("no channel file imports analytics or the notifications service", () => {
    for (const f of CHANNEL_FILES) {
      const src = read(f);
      expect({
        f,
        analytics: /@academorix\/analytics|posthog|gtag|captureEvent/i.test(src),
      }).toEqual({ f, analytics: false });
      expect({
        f,
        notify: /\bnotifications\b.*~encore\/clients|~encore\/clients.*\bnotifications\b/.test(src),
      }).toEqual({ f, notify: false });
      expect({ f, notifyLib: /lib\/notify|sendNotification|notifyMember/.test(src) }).toEqual({
        f,
        notifyLib: false,
      });
    }
  });

  it("every audit record in the linking code carries ids and counts only", () => {
    const src = read("link.ts");
    const audits = [...calls(src, /systemAuditMessage\(/g), ...calls(src, /recordAudit\(/g)];
    expect(audits.length).toBeGreaterThanOrEqual(6);
    for (const a of audits) {
      expect(a).not.toMatch(/senderId|senderHint|senderHash|phone|\bcode\b|token|hint/);
      for (const field of a.matchAll(/field: "([a-z_]+)"/g))
        expect(["link", "member", "links", "replaced", "consent"]).toContain(field[1]);
    }
  });

  it("the verified phone is read in one place and only compared as a hash", () => {
    const src = read("link.ts");
    expect(src.match(/verifiedPhone\(/g)).toHaveLength(1); // verifiedPhoneOf only
    const rule = read("link-rule.ts");
    expect(rule).toContain("senderHash(channel, verifiedPhone)");
  });

  it("nothing stores the sender id: only its hash and the four-character hint reach a row or the cache", () => {
    const src = read("link.ts");
    for (const m of src.matchAll(/em\.create\(AssistantChannelLinkRow, \{([\s\S]*?)\}\);/g)) {
      expect(m[1]).not.toMatch(/senderId/);
      expect(m[1]).toMatch(/senderHash:/);
    }
    const pending = read("link-pending.ts");
    expect(pending).not.toMatch(/senderId/);
  });

  it("ACA-2748: the app-started link keeps the start code's hash only and replies with fixed words", () => {
    const rule = read("chat-start-rule.ts");
    // The stored start holds the code's hash, never the code (`tokenHash: string` only).
    const start = /export interface ChatStart \{([\s\S]*?)\n\}/.exec(rule)?.[1] ?? "";
    expect(start).toContain("tokenHash: string");
    expect(start).not.toMatch(/\btoken: |senderId|\bcode: /);
    const src = read("link.ts");
    // The chat's replies to a start code are the fixed lines (or the "wait" line), nothing else.
    const body = /export async function startReply\([\s\S]*?\n\}/.exec(src)?.[0] ?? "";
    for (const r of body.matchAll(/return ([^;]+);/g))
      expect(r[1]).toMatch(
        /^(null|CHAT_START_MISSED\[locale\]|CHAT_START_CLAIMED\[locale\]|LINK_WAIT\[locale\])$/,
      );
    // The start's store keeps the code's hash and the claiming chat's hash and hint only.
    expect(read("link-pending.ts")).not.toMatch(/senderId/);
  });

  it("the linking reply never names the sender's number (only the sign-in link and fixed words)", () => {
    const src = read("link.ts");
    for (const c of calls(src, /linkReplyText\(/g)) expect(c).not.toMatch(/senderId|hint/);
  });
});
