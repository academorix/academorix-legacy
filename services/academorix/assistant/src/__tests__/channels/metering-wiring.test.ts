import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * ACA-2751 wiring, read from the source: every model call a channel or the morning brief makes
 * names its channel (so the engine meters it there, in credits as in the app), and every
 * outside-assistant tool call is counted (never charged) whether it ran or was refused. A channel
 * adapter added later (WhatsApp ACA-2735, Telegram ACA-2737, email ACA-2738, Apple ACA-2739, the
 * one brain ACA-2717) fails here until its model calls carry `channel`.
 */

const here = dirname(fileURLToPath(import.meta.url));
const assistant = join(here, "..");

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [p] : [];
  });

/** The text of the call that opens at `start` (up to its matching closing parenthesis). */
function callText(src: string, start: number): string {
  let depth = 0;
  for (let i = src.indexOf("(", start); i < src.length; i++) {
    if (src[i] === "(") depth++;
    else if (src[i] === ")" && --depth === 0) return src.slice(start, i + 1);
  }
  return src.slice(start);
}

const MODEL_CALL = /\b(?:ai\.(?:generate|stream|step|stepOnce)|remoteModel)\s*\(/g;

describe("every channel's model call names its channel", () => {
  const files = [
    ...sources(join(here, "../../modules/ai_consent/functions/brief")),
    ...sources(join(here, "../../modules/ai_consent/functions/channels")),
  ];

  it("finds the brief's runner", () => {
    expect(files.some((f) => f.endsWith(join("brief", "runner.ts")))).toBe(true);
  });

  for (const file of files) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(MODEL_CALL)) {
      it(`${file.slice(assistant.length + 1)}: ${m[0]} at ${m.index} passes channel`, () => {
        expect(callText(src, m.index)).toMatch(/\bchannel\s*:/);
      });
    }
  }

  it("the morning brief is metered as the brief", () => {
    const src = readFileSync(
      join(
        assistant,
        "..",
        "..",
        "academorix",
        "assistant",
        "src",
        "modules",
        "ai_consent",
        "functions",
        "brief",
        "runner.ts",
      ),
      "utf8",
    );
    const at = src.search(/\bai\.generate\s*\(/);
    expect(at).toBeGreaterThan(-1);
    expect(callText(src, at)).toContain('channel: "brief"');
    // The brief's email is recorded as a send, once per run.
    expect(src).toMatch(
      /recordChannelSend\(a, "email", \{ mode: "session", refId: `brief:\$\{runId\}` \}\)/,
    );
  });
});

describe("the one brain meters each chat channel's turns on that channel", () => {
  // ACA-2717: WhatsApp, Telegram, email and Apple turns run through chat-agent.ts
  // `agentSession`, so every model call there carries the session's channel (in_app is the
  // engine's default and is left off the wire by remoteModel).
  const src = readFileSync(join(here, "../../modules/chat/services/chat-agent.service.ts"), "utf8");
  const calls = [...src.matchAll(MODEL_CALL)].filter((m) => !m[0].startsWith("ai.step"));

  it("finds the brain's model calls", () => {
    expect(calls.length).toBeGreaterThanOrEqual(4);
  });

  for (const m of calls) {
    it(`chat-agent.ts: ${m[0]} at ${m.index} passes channel`, () => {
      expect(callText(src, m.index)).toMatch(/\bchannel\s*[:,\n]/);
    });
  }
});

describe("every outside-assistant tool call is counted, never charged", () => {
  it("the OAuth MCP server counts each refusal and each call that runs, before the tool", () => {
    const src = readFileSync(
      join(
        assistant,
        "..",
        "..",
        "academorix",
        "assistant",
        "src",
        "modules",
        "ai_consent",
        "functions",
        "mcp",
        "server.ts",
      ),
      "utf8",
    );
    const body = src.slice(src.indexOf("async function callTool("));
    expect(body.match(/countOutside\(s\.a, s\.clientId, "refused"\)/g)).toHaveLength(3);
    const ok = body.indexOf('countOutside(s.a, s.clientId, "ok")');
    expect(ok).toBeGreaterThan(-1);
    expect(ok).toBeLessThan(body.indexOf("callBillingTool("));
    expect(ok).toBeGreaterThan(body.indexOf("takeLimit("));
  });

  it("the billing MCP endpoint does the same", () => {
    const src = readFileSync(
      join(
        assistant,
        "..",
        "..",
        "academorix",
        "assistant",
        "src",
        "modules",
        "ai_consent",
        "functions",
        "mcp",
        "legacy.ts",
      ),
      "utf8",
    );
    const body = src.slice(src.indexOf('case "tools/call"'));
    expect(body.match(/countOutsideCall\(caller, outside, "refused"\)/g)).toHaveLength(4);
    const ok = body.indexOf('countOutsideCall(caller, outside, "ok")');
    expect(ok).toBeGreaterThan(body.indexOf("takeAiLimit("));
    expect(ok).toBeLessThan(body.indexOf("callBillingTool("));
  });

  it("counting never charges: the counter is the engine's outside-call endpoint, not a model call", () => {
    const src = readFileSync(
      join(
        assistant,
        "..",
        "..",
        "academorix",
        "assistant",
        "src",
        "modules",
        "ai_consent",
        "functions",
        "channels",
        "metering.ts",
      ),
      "utf8",
    );
    expect(src).toContain("ai.countOutsideCall(");
    expect(src).not.toMatch(MODEL_CALL);
  });
});

describe("chat replies are recorded as the linked person, never as the message says (ACA-2751)", () => {
  const read = (...p: string[]) => readFileSync(join(assistant, ...p), "utf8");

  it("the linked caller's recorder is bound to the AuthData the link record gave", () => {
    const src = read(
      "..",
      "..",
      "academorix",
      "assistant",
      "src",
      "modules",
      "ai_consent",
      "functions",
      "channels",
      "ports.ts",
    );
    const body = src.slice(src.indexOf("export function linkedCaller("));
    expect(body).toContain("recordSend: (sent) => recordChannelSend(a, channel, sent)");
  });

  it("the brain hands back the resolved caller's recorder only", () => {
    const src = read(
      "..",
      "..",
      "academorix",
      "assistant",
      "src",
      "modules",
      "ai_consent",
      "functions",
      "channels",
      "brain.ts",
    );
    expect(src).toContain("payer = caller.recordSend ?? null;");
    expect(src.indexOf("payer = caller.recordSend")).toBeGreaterThan(
      src.indexOf("const caller = await ports.resolve(channel, senderId);"),
    );
  });

  const webhooks: [string, string, string][] = [
    [
      "telegram-rule.ts",
      "await bot.sendMessage(",
      "meterReply(reply, sent, `tg:${update.update_id}`)",
    ],
    ["apple-rule.ts", "await provider.reply(", "meterReply(reply, sent, `apple:${event.id}`)"],
    ["email-rule.ts", "await deps.send(email.from, props, key)", "meterReply(reply, 1, key)"],
  ];
  for (const [file, send, meter] of webhooks)
    it(`${file} records its reply after sending, through the reply's recorder`, () => {
      const src = read("channels", file);
      expect(src).toContain(meter);
      expect(src.indexOf(meter)).toBeGreaterThan(src.indexOf(send));
      expect(src).not.toMatch(/recordChannelSend\s*\(/);
    });

  it("only the linked caller and the brief's runner call recordChannelSend", () => {
    const callers = [
      ...sources(join(here, "../../modules/ai_consent/functions/brief")),
      ...sources(join(here, "../../modules/ai_consent/functions/channels")),
    ]
      .filter((f) => !f.endsWith(join("channels", "metering.ts")))
      .filter((f) => /\brecordChannelSend\s*\(/.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(assistant.length + 1))
      .sort();
    expect(callers).toEqual([join("brief", "runner.ts"), join("channels", "ports.ts")].sort());
  });
});
