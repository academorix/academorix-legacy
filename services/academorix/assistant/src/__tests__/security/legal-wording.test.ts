import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AI_CONNECTOR_GRANT_DAYS,
  AI_CONSENT_TEXT_VERSION,
  AI_NOTICE_VERSION,
  RETENTION_WINDOWS,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * ACA-2753 done-when: the legal wording for outside assistants and chat channels is drafted (Rania drafts;
 * counsel and the owner approve outside the workflow), and the consent texts exist per channel. This test keeps
 * the drafts honest: they stay drafts, they list the providers, they say what the owner's working positions say,
 * every consent text is in English, Arabic and Russian with the same lines, the numbers match the code, no flag
 * is switched on, and the pinned legal text of v1.0 and v1.0.1 is not touched by them.
 */

const security = dirname(fileURLToPath(import.meta.url));
const root = resolve(security, "../../../../../..");
const read = (p: string): string => readFileSync(resolve(root, p), "utf8");

const DRAFT_PATH =
  "apps/academorix/docs/src/internal/policies/legal/drafts/v1.0.2-outside-assistants-and-chat-channels.md";
const draft = read(DRAFT_PATH);
const consentFile = read("apps/academorix/docs/src/internal/policies/ai-consent-texts.md");
const subProcessors = read("apps/academorix/docs/src/internal/policies/sub-processors.md");

/** Part D of the consent texts: from its heading to the next Part or the open decisions. */
const partD = ((): string => {
  const start = consentFile.indexOf("## Part D. Outside assistants and chat channels");
  if (start < 0) throw new Error("ai-consent-texts.md: the Part D heading is missing");
  const rest = consentFile.slice(start + 3);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
})();

/** One text of Part D: from its `### Dn.` heading to the next `### `. */
function textBody(id: string): string {
  const start = partD.search(new RegExp(`^### ${id}\\. `, "m"));
  expect(start, `heading of ${id}`).toBeGreaterThanOrEqual(0);
  const rest = partD.slice(start + 4);
  const next = rest.search(/^### /m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** One language block of a text that has bold language markers (D1 to D8). */
function langBlock(body: string, label: string): string {
  const i = body.indexOf(`**${label}`);
  expect(i, label).toBeGreaterThanOrEqual(0);
  const rest = body.slice(i);
  const lineEnd = rest.indexOf("\n");
  const after = rest.slice(lineEnd + 1);
  const next = after.search(/^(\*\*|Truth check)/m);
  return next < 0 ? after : after.slice(0, next);
}

/** The bullet lines of a block, each with its label (the words before the first colon) cut off. */
function bullets(block: string): string[] {
  const out: string[] = [];
  for (const line of block.split("\n")) {
    if (!line.startsWith("- ")) continue;
    const colon = line.indexOf(":");
    out.push(colon < 0 ? line.slice(2) : line.slice(colon + 1).trim());
  }
  return out;
}

/** `a/{b,c}.md` as `a/b.md` and `a/c.md`; a path without braces as itself. */
function expandBraces(path: string): string[] {
  const m = /^(.*)\{([^}]*)\}(.*)$/.exec(path);
  if (!m) return [path];
  return (m[2] ?? "").split(",").map((alt) => `${m[1] ?? ""}${alt}${m[3] ?? ""}`);
}

const EN = "English (final for counsel)";
const AR = "Arabic (DRAFT for native read)";
const RU = "Russian (DRAFT for native read)";

const CHANNELS: readonly { id: string; name: string; provider: string }[] = [
  { id: "D1", name: "WhatsApp", provider: "Meta" },
  { id: "D2", name: "Telegram", provider: "Telegram" },
  { id: "D3", name: "Email", provider: "Resend" },
  { id: "D4", name: "Apple Messages for Business", provider: "Apple" },
];

/** The texts with bold language markers: the four channels, the brief, the connections and the academy notices. */
const FULL: readonly string[] = ["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8"];

/** The lines the English of each text carries, in order. */
const LABELS: Readonly<Record<string, readonly string[]>> = {
  channel: [
    "- Title:",
    "- What is sent:",
    "- To whom:",
    "- How long:",
    "- Your control:",
    "- Checkbox:",
    "- Button:",
  ],
  notice: [
    "- Title:",
    "- What is sent:",
    "- To whom:",
    "- Your instruction:",
    "- How long and control:",
    "- Checkbox:",
    "- Button:",
  ],
};

const FLAGS: readonly string[] = [
  "ai.oauth",
  "ai.connectors.staff",
  "ai.tools.generated",
  "ai.mcp.server",
  "ai.mcp.apps",
  "ai.channels.whatsapp",
  "ai.channels.telegram",
  "ai.channels.email",
  "ai.channels.apple",
  "ai.morningBrief",
  "ai.policies",
  "ai.publicHelp",
];

describe("the legal v1.0.2 draft for outside assistants and chat channels", () => {
  it("is a draft: never marked signed, never ticked off", () => {
    expect(draft).toContain("**Status: DRAFT, not published, not sent.");
    expect(draft).toContain("Not signed. This draft is not approved.");
    const signOff = draft.slice(draft.indexOf("## 9. Sign-off"));
    const rows = signOff
      .split("\n")
      .filter((l) => l.startsWith("|") && !l.startsWith("| ---"))
      .map((l) =>
        l
          .split("|")
          .slice(1, -1)
          .map((c) => c.trim()),
      );
    const filled = rows.filter(
      (cells) => cells.length === 6 && cells[0] !== "Role" && cells.slice(2).some((c) => c !== ""),
    );
    expect(filled).toEqual([]);
    expect(draft).not.toMatch(/\[x\]/i);
    expect(draft).not.toMatch(/\bsigned off\b/i);
  });

  it("has the sections of the issue, in order", () => {
    const found = [...draft.matchAll(/^## (\d+)\. /gm)].map((m) => Number(m[1]));
    expect(found).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const id of ["P1", "P2", "P3", "P4", "P5", "P6", "P7"])
      expect(draft, id).toContain(`**${id}.`);
    for (const id of ["D1", "D2", "D3", "D4", "D5", "D6"]) expect(draft, id).toContain(`**${id}.`);
    for (const id of ["T1", "T2", "T3"]) expect(draft, id).toContain(`**${id}.`);
  });

  it("lists Meta, Telegram, the Apple messaging service provider and the inbound mail provider", () => {
    const p4 = draft.slice(draft.indexOf("**P4."), draft.indexOf("**P5."));
    const d5 = draft.slice(draft.indexOf("**D5."), draft.indexOf("**D6."));
    const parts: readonly (readonly [string, string])[] = [
      ["P4", p4],
      ["D5", d5],
    ];
    for (const [where, text] of parts) {
      expect(text, `${where} Meta`).toContain("Meta Platforms (WhatsApp Business Platform");
    }
    expect(p4).toContain("Apple (Messages for Business)");
    expect(p4).toContain("Telegram — delivery of Telegram messages");
    expect(p4).toContain("[Name of the messaging service provider, NAME WHEN CHOSEN]");
    expect(p4).toContain("[Name of the inbound mail provider, NAME WHEN CONFIRMED]");
    expect(d5).toContain("The other three are as P4.");
    // each provider is described as used only when an academy turns it on
    expect(
      p4.match(/only when an academy and a person turn it on/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(3);
  });

  it("says a guardian's own assistant is a user-directed disclosure, pending counsel question 9", () => {
    const d2 = draft.slice(draft.indexOf("**D2."), draft.indexOf("**D3."));
    expect(d2).toContain("**[PENDING Q9]**");
    expect(d2).toContain("directs that disclosure themselves");
    expect(d2).toContain("the outside assistant is not our sub-processor");
    expect(draft).toContain("ACA-2762");
    for (const id of ["P3.", "P4.", "D5.", "T1."]) {
      const from = draft.indexOf(`**${id}`);
      const section = draft.slice(from, from + 6000);
      expect(section, id).toContain("PENDING Q9");
    }
  });

  it("says staff connections happen on the academy's instruction", () => {
    const d2 = draft.slice(draft.indexOf("**D2."), draft.indexOf("**D3."));
    expect(d2).toContain("happens on the Academy's instruction");
    expect(d2).toContain("The Academy's own switches are its documented instructions");
    expect(d2).toContain("the Academy decides which staff may connect");
    expect(draft).toContain("a staff connection happens on the academy's instruction");
    const t1 = draft.slice(draft.indexOf("**T1."), draft.indexOf("**T2."));
    expect(t1).toContain("whether its staff may connect an outside assistant");
  });

  it("offers the Telegram alternative if counsel decides it is a channel the person directs", () => {
    expect(draft).toContain("Alternative for Telegram if counsel answers question 2");
    expect(draft).toContain("[PENDING Q2]");
  });

  it("names the three version decisions and that nobody is asked again unless counsel requires it", () => {
    const s5 = draft.slice(
      draft.indexOf("## 5. Versions"),
      draft.indexOf("## 6. What stays pinned"),
    );
    expect(s5).toContain("Nobody is asked again unless counsel requires it.");
    for (const v of ["V1", "V2", "V3"]) expect(s5, v).toContain(`**${v}.**`);
    // the values the draft says are in the code today are the ones in the code
    expect(s5).toContain(`\`${AI_NOTICE_VERSION}\``);
    expect(s5).toContain(`\`${AI_CONSENT_TEXT_VERSION}\``);
    expect(s5).toContain("`AI_NOTICE_VERSION`");
    expect(s5).toContain("`AI_CONSENT_TEXT_VERSION`");
    expect(s5).toContain("`FAMILY_CONSENT_VERSION`");
    expect(s5).toContain("`material: false`");
    // V3 is settled (CTO ruling of 3 Dec 2026, ACA-3953): the family consent follows the newest
    // MATERIAL legal version, never `LEGAL_VERSION`, so a non-material version asks no guardian again
    const family = read("packages/academorix/domain/src/core/safety/family-consent.ts");
    expect(family).toContain(
      "export const FAMILY_CONSENT_VERSION = familyConsentVersionFor(LEGAL_VERSION);",
    );
    expect(family).toMatch(
      /return `\$\{materialVersionOf\(legalVersion, versions\)\}\+\$\{wording\}`;/,
    );
    expect(family).not.toMatch(/FAMILY_CONSENT_VERSION = `\$\{LEGAL_VERSION\}\+/);
  });

  it("leaves the pinned legal text alone and says so", () => {
    const s6 = draft.slice(draft.indexOf("## 6. What stays pinned"), draft.indexOf("## 7. Blanks"));
    expect(s6).toContain(
      "`apps/academorix/docs/src/internal/policies/legal/v1.0/` and `apps/academorix/docs/src/internal/policies/legal/v1.0.1/` are not touched",
    );
    expect(s6).toContain("legal-v1.script.mjs --check");
    for (const f of ["privacy", "dpa", "terms"]) {
      for (const v of ["v1.0", "v1.0.1"]) {
        for (const lang of ["en", "ar"]) {
          const text = read(
            `apps/academorix/docs/src/internal/policies/legal/${v}/${f}.${lang}.md`,
          );
          expect(text, `${v}/${f}.${lang}`).not.toMatch(/Telegram|Messages for Business/);
        }
      }
    }
  });

  it("asks counsel the questions it needs answered, including question 9", () => {
    const s8 = draft.slice(
      draft.indexOf("## 8. Questions for counsel"),
      draft.indexOf("## 9. Sign-off"),
    );
    const numbered = [...s8.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    expect(numbered).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(s8).toContain("ACA-2762");
    expect(s8).toContain("transfer by Figentra or a disclosure the person directs");
  });

  it("every flag is named, stays off in production and out of every all-on list", () => {
    for (const f of FLAGS) expect(draft, f).toContain(`\`${f}\``);
    expect(draft).toContain("Every flag stays OFF in production and out of every all-on list");
    expect(draft).not.toMatch(/\b(?:is|are|stays?|turned|switched) on in production\b/i);
    expect(partD.replace(/\s+/g, " ")).toContain(
      "is OFF in production and out of every all-on list",
    );
    expect(partD).not.toMatch(/\b(?:is|are|stays?|turned|switched) on in production\b/i);
  });

  it("names no RAKEZ, no secret value and no personal detail", () => {
    const texts: readonly (readonly [string, string])[] = [
      ["draft", draft],
      ["part D", partD],
      ["sub-processors", subProcessors],
    ];
    for (const [where, text] of texts) {
      expect(text, where).not.toMatch(/rakez/i);
      expect(text, where).not.toMatch(/(?:sk|xox[bp]|ghp|AKIA)[-_A-Za-z0-9]{10,}/);
      expect(text, where).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
    }
  });

  it("every file it cites exists", () => {
    const tokens = [...draft.matchAll(/`([^`\s]+)`/g)].map((m) => m[1] ?? "");
    const paths = tokens.filter((t) => /^(docs|services|packages|apps|tools)\//.test(t));
    expect(paths.length).toBeGreaterThan(8);
    const missing = paths.flatMap(expandBraces).filter((p) => {
      // the folder the build lane creates when the draft is approved
      if (p === "apps/academorix/docs/src/internal/policies/legal/v1.0.2/") return false;
      return !existsSync(resolve(root, p.replace(/:\d+(-\d+)?$/, "")));
    });
    expect(missing).toEqual([]);
  });
});

describe("the consent texts per channel (apps/academorix/docs/src/internal/policies/ai-consent-texts.md part D)", () => {
  it("is a draft that is not in code and changes no live version", () => {
    expect(partD).toContain("DRAFT for the owner and counsel, ACA-2753");
    expect(partD).toContain("**Nothing here is in code, and nothing here is live.**");
    expect(partD).toContain(
      `\`AI_NOTICE_VERSION\` stays \`${AI_NOTICE_VERSION}\` and \`AI_CONSENT_TEXT_VERSION\` stays \`${AI_CONSENT_TEXT_VERSION}\``,
    );
    // development's values after 22d (ACA-2872 r7, ACA-2630) and the interim EU hosting (ACA-3137:
    // the consent text's location words, and in wave e3 the academy notice's); part D moves neither
    expect(AI_NOTICE_VERSION).toBe("2026-12-03.1");
    expect(AI_CONSENT_TEXT_VERSION).toBe("2026-12-03.1");
  });

  it("has one text for each of the four channels, the brief, the connections, the notices and the fixed replies", () => {
    const found = [...partD.matchAll(/^### (D\d+)\. /gm)].map((m) => m[1]);
    expect(found).toEqual(["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10"]);
    for (const c of CHANNELS)
      expect(textBody(c.id).split("\n")[0], c.id).toContain(c.name === "Email" ? "Email" : c.name);
    expect(textBody("D5")).toContain("morning brief");
    expect(textBody("D6")).toContain("outside assistant");
    expect(textBody("D7")).toContain("staff");
    expect(textBody("D8")).toContain("chat channel on");
  });

  it.each(FULL)("%s is in English, Arabic and Russian with the same lines", (id) => {
    const body = textBody(id);
    const en = langBlock(body, EN);
    const ar = langBlock(body, AR);
    const ru = langBlock(body, RU);
    const labels = id === "D7" || id === "D8" ? LABELS.notice : LABELS.channel;
    let at = -1;
    for (const l of labels ?? []) {
      const i = en.indexOf(l);
      expect(i, `${id} ${l}`).toBeGreaterThan(at);
      at = i;
    }
    expect(bullets(en).length, `${id} en lines`).toBe(7);
    expect(bullets(ar).length, `${id} ar lines`).toBe(7);
    expect(bullets(ru).length, `${id} ru lines`).toBe(7);
    expect(ar).toMatch(/[؀-ۿ]/);
    expect(ru).toMatch(/[Ѐ-ӿ]/);
    expect(en).not.toMatch(/[؀-ۿЀ-ӿ]/);
    for (const line of bullets(en)) expect(line.length, `${id} empty line`).toBeGreaterThan(8);
  });

  it.each(FULL)("%s has a truth check for the build", (id) => {
    expect(textBody(id)).toMatch(/^Truth check: .{40,}/m);
  });

  it.each(CHANNELS)(
    "$name: names its provider, 90 days, STOP, and that typing never approves",
    (c) => {
      const en = langBlock(textBody(c.id), EN);
      expect(en).toContain(c.provider);
      expect(en).toContain("90 days");
      expect(en).toContain("STOP");
      expect(en).toMatch(/never by typing "yes"|A reply never approves a change/);
      // the provider keeps its own copy and we say we cannot delete it
      expect(en).toMatch(/we cannot delete/);
      // the safety lines
      expect(en).toContain("Never medical, safeguarding or message records");
      expect(en).toContain("never a date of birth or contact details");
      expect(en).toContain(
        "a child's first name only if their guardian has said yes to AI for that child",
      );
      // storage stays in Qatar
      expect(en).toContain("stored in Qatar (Doha)");
      // the Arabic carries the Arabic-Indic number for the 90 days
      expect(langBlock(textBody(c.id), AR)).toContain("٩٠");
    },
  );

  it("the tenth text, the fixed replies, holds no academy data and covers the three cases", () => {
    const d10 = textBody("D10");
    for (const h of [
      "To someone whose number or address is not linked",
      "After STOP",
      "After unlinking",
    ])
      expect(d10, h).toContain(`**${h}**`);
    expect(d10).toContain("{link}");
    for (const lang of [
      "English (final for counsel)",
      "Arabic (DRAFT for native read)",
      "Russian (DRAFT for native read)",
    ])
      expect(
        d10.match(new RegExp(`- ${lang.replace(/[()]/g, "\\$&")}:`, "g"))?.length ?? 0,
        lang,
      ).toBe(3);
  });

  it("D9 is shown only if counsel requires a re-ask, and the live versions stay", () => {
    const d9 = textBody("D9");
    expect(d9).toContain("**Not shown unless counsel answers question 5");
    expect(d9).toContain("`AI_CONSENT_TEXT_VERSION` becomes `2026-11-29.1`");
    expect(d9).toContain("A2 addition, guardian");
    expect(d9).toContain("A2a addition, adult athlete");
  });

  it("every blank in an English text is a known one", () => {
    const allowed: readonly RegExp[] = [
      /^Meta's processing location$/,
      /^Telegram's processing location$/,
      /^the messaging service provider$/,
      /^the messaging service provider's processing location$/,
      /^the mail provider$/,
      /^the mail provider's processing location$/,
      /^confirm[^\]]*$/,
      /^Option for counsel: [^\]]*$/,
    ];
    for (const id of [...FULL, "D9", "D10"]) {
      const body = textBody(id);
      // English lines only: from the English marker to the Arabic one (or, for D9 and D10, the English bullets)
      const english =
        id === "D9" || id === "D10"
          ? body
              .split("\n")
              .filter((l) => l.startsWith("- English"))
              .join("\n")
          : langBlock(body, EN);
      for (const m of english.matchAll(/\[([^\]]+)\]/g)) {
        const inner = m[1] ?? "";
        expect(
          allowed.some((re) => re.test(inner)),
          `${id} blank [${inner}]`,
        ).toBe(true);
      }
    }
  });

  it("ties the numbers to the code: 90 days, 30 days, 50 rows", () => {
    expect(AI_CONNECTOR_GRANT_DAYS).toBe(90);
    expect(RETENTION_WINDOWS["retention.ai.workingCopyDays"].default).toBe(90);
    expect(RETENTION_WINDOWS["retention.connectors.purgeDays"].default).toBe(30);
    const d6 = langBlock(textBody("D6"), EN);
    expect(d6).toContain("90 days");
    expect(d6).toContain("30 days");
    expect(d6).toContain("at most 50 rows");
    expect(langBlock(textBody("D7"), EN)).toContain("90 days");
    expect(langBlock(textBody("D7"), EN)).toContain("at most 50 rows");
    expect(langBlock(textBody("D8"), EN)).toContain("90 days");
    expect(langBlock(textBody("D8"), EN)).toContain("30 days' notice");
  });

  it("Arabic and Russian texts keep the Arabic-Indic digit rule: no Latin digits in Arabic outside a note", () => {
    for (const id of FULL) {
      const ar = langBlock(textBody(id), AR).replace(/\[[^\]]*\]/g, "");
      expect(ar, id).not.toMatch(/[0-9]/);
    }
  });

  it("says the same places as the legal text: Qatar for storage, the US and the EU (Sweden) for the model, never Ireland", () => {
    expect(partD).not.toMatch(/Ireland/);
    for (const id of ["D1", "D2", "D3", "D4", "D8"]) {
      const en = langBlock(textBody(id), EN);
      expect(en, id).toContain("Anthropic's Claude API in the United States");
      expect(en, id).toContain("Amazon Bedrock in the EU (Sweden)");
    }
    for (const f of ["privacy", "dpa"])
      expect(read(`apps/academorix/docs/src/internal/policies/legal/v1.0.1/${f}.en.md`)).toContain(
        "EU (Sweden)",
      );
  });

  it("the staff notice is the academy's instruction, owner-only, and the guardian screen says the guardian directs it", () => {
    const d7 = langBlock(textBody("D7"), EN);
    expect(d7).toContain("staff connect on the academy's instruction");
    expect(d7).toContain("I instruct Academorix");
    expect(textBody("D7")).toContain("owner-only");
    const d6 = langBlock(textBody("D6"), EN);
    expect(d6).toContain("It is your own assistant");
    expect(d6).toContain("{client}");
    expect(textBody("D6")).toContain("counsel question 9, ACA-2762");
  });
});

describe("the sub-processor list (apps/academorix/docs/src/internal/policies/sub-processors.md)", () => {
  const rowFor = (name: string): string => {
    const line = subProcessors.split("\n").find((l) => l.startsWith(`| ${name}`));
    expect(line, name).toBeDefined();
    return line ?? "";
  };

  it("lists Meta for the assistant, Telegram, the Apple messaging service provider and the inbound mail provider", () => {
    const meta = rowFor("Meta (WhatsApp Business Platform)");
    expect(meta).toContain("Academorix Assistant");
    expect(meta).toContain("ai.channels.whatsapp");
    expect(rowFor("Telegram")).toContain("ai.channels.telegram");
    expect(rowFor("Apple (Messages for Business)")).toContain("ACA-2757");
    expect(rowFor("Inbound mail provider")).toContain("ai.channels.email");
  });

  it("each new row is off until the academy turns the channel on, and every unknown location says to confirm", () => {
    for (const name of [
      "Meta (WhatsApp Business Platform)",
      "Telegram",
      "Apple (Messages for Business)",
      "Inbound mail provider",
    ]) {
      const cells = rowFor(name)
        .split("|")
        .map((c) => c.trim());
      expect(cells.at(-2), `${name} pilot`).toMatch(/^No/);
      expect(cells.join(" "), name).toMatch(/to confirm/i);
    }
  });

  it("says outside assistants are not sub-processors, pending counsel question 9", () => {
    const section2 = subProcessors.slice(
      subProcessors.indexOf("## 2. Not sub-processors"),
      subProcessors.indexOf("## 3. Changes"),
    );
    expect(section2).toContain("Claude, ChatGPT, Cursor and Codex");
    expect(section2).toContain("ACA-2762");
  });
});
