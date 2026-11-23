import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * ACA-2163: a sender address lives in ONE place, `services/lib/env-config.ts` (`email.from`), so
 * academy mail can move to the sending subdomain (`mail.academorix.com`) and production's switch is
 * one line. This fails on a hard-coded Academorix sender anywhere else in `services/` or
 * `packages/academorix/emails/`. A recipient (a team inbox, a contact in a footer, a seed login)
 * is not a sender and is not matched: the patterns are the From forms only.
 */

const REPO = join(__dirname, "..", "..");
const ROOTS = ["services", join("packages", "academorix", "emails")];
const SKIP_DIRS = new Set(["node_modules", "generated", "dist", ".turbo", "encore.gen"]);
const CODE = /\.(ts|tsx|mts|cts|js|mjs)$/;

/** The one config, plus the tests that intentionally name a sender (they assert on the sandbox value). */
const ALLOWLIST = new Set(
  [
    "services/lib/env-config.ts",
    "services/lib/mail-sender-guard.test.ts",
    "services/platform/notifications/providers/ses.test.ts",
    "services/platform/notifications/providers/from.test.ts",
    "services/platform/notifications/web-push.test.ts",
  ].map((p) => p.split("/").join(sep)),
);

const DOMAIN = String.raw`(?:[a-z0-9-]+\.)*academorix\.com`;
/** The From forms: the `notifications@` local part, a display-name address `Name <x@…>`, a `from:` / `From:` / `FromEmailAddress` value. */
const SENDER_PATTERNS: RegExp[] = [
  new RegExp(String.raw`notifications@${DOMAIN}`, "i"),
  new RegExp(String.raw`<[^<>\s@]+@${DOMAIN}>`, "i"),
  new RegExp(String.raw`\bfrom\s*:\s*[\`"'][^\`"']*@${DOMAIN}`, "i"),
  new RegExp(String.raw`\bFromEmailAddress\b[^\n]*@${DOMAIN}`),
  new RegExp(String.raw`\b(?:EMAIL_FROM|LEADS_FROM|MAIL_FROM)\b[^\n]*@${DOMAIN}`),
];

const isHardCodedSender = (line: string) => SENDER_PATTERNS.some((re) => re.test(line));

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* files(p);
    else if (CODE.test(name)) yield p;
  }
}

describe("mail sender guard (ACA-2163)", () => {
  it("the matcher catches the From forms and ignores recipients", () => {
    for (const bad of [
      'const FROM = "Academorix <notifications@academorix.com>";',
      "`${name} via Academorix <notifications@mail.academorix.com>`",
      'from: "Academorix <hello@academorix.com>",',
      "const LEADS_FROM = 'hello@academorix.com';",
      'From: { Email: "notifications@academorix.com", Name: "Academorix" },',
      "FromEmailAddress: formatFrom(x) // support@academorix.com",
    ])
      expect(isHardCodedSender(bad), bad).toBe(true);
    for (const ok of [
      'const TEAM_INBOX = "hello@academorix.com";',
      'default: "support@academorix.com",',
      'email: "review@academorix.com",',
      "from: envConfig().email.from.account,",
      "const from = fromFor(input);",
    ])
      expect(isHardCodedSender(ok), ok).toBe(false);
  });

  it("no Academorix sender is written anywhere but the env config", () => {
    const hits: string[] = [];
    let scanned = 0;
    for (const root of ROOTS)
      for (const f of files(join(REPO, root))) {
        const rel = relative(REPO, f);
        if (ALLOWLIST.has(rel)) continue;
        scanned += 1;
        readFileSync(f, "utf8")
          .split("\n")
          .forEach((line, i) => {
            if (isHardCodedSender(line)) hits.push(`${rel}:${i + 1}`);
          });
      }
    expect(scanned).toBeGreaterThan(500);
    expect(
      hits,
      "a sender address belongs in services/lib/env-config.ts (envConfig().email.from)",
    ).toEqual([]);
  });

  it("every allowlisted file exists (a rename must not leave a stale exemption)", () => {
    for (const rel of ALLOWLIST) expect(statSync(join(REPO, rel)).isFile()).toBe(true);
  });
});
