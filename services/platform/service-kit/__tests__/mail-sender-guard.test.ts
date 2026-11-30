import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { configFor } from "../env-config";

/*
 * ACA-2163: a sender address lives in ONE place, `services/platform/service-kit/env-config.ts` (`email.from`), so
 * academy mail can move to the sending subdomain (`mail.academorix.com`) and production's switch is
 * one line. This fails on a hard-coded Academorix sender anywhere else in `services/` or
 * `packages/academorix/emails/`. A recipient (a team inbox, a contact in a footer, a seed login)
 * is not a sender and is not matched: the patterns are the From forms only.
 *
 * Scope: `services/`, `packages/academorix/emails/`, `apps/` and `workers/`. The landing's lead
 * forms (`apps/academorix/landing/src/functions/forms/deliver.function.ts`, `forms@academorix.com`) send as the ACCOUNT class, from
 * the root, on purpose; they are allowlisted and checked to stay on the root domain.
 */

const REPO = join(__dirname, "../../..", "../../..");
const ROOTS = ["services", join("packages", "academorix", "emails"), "apps", "workers"];
const SKIP_DIRS = new Set([
  "node_modules",
  "generated",
  "dist",
  "build",
  "out",
  "coverage",
  ".turbo",
  "encore.gen",
]);
const CODE = /\.(ts|tsx|mts|cts|js|mjs)$/;

/** The one config, plus the tests that intentionally name a sender (they assert on the sandbox value). */
/** Root senders (the ACCOUNT class): the landing's lead-form mail and its demo mock-up. They must stay on the root. */
const ROOT_SENDERS = [
  "apps/academorix/landing/src/functions/forms/deliver.function.ts",
  "apps/academorix/landing/src/constants/marketing/content/docs/land/demo.constant.ts",
].map((p) => p.split("/").join(sep));
/** Marketing copy that shows the academy sender address. It must say the address production sends from. */
const SENDER_COPY = [
  "apps/academorix/landing/src/constants/marketing/content/docs/land/addons-pages-brand.constant.ts",
  "apps/academorix/landing/src/constants/marketing/content/ar/land/addons.constant.ts",
  "apps/academorix/landing/src/constants/marketing/content/ru/land/addons.constant.ts",
].map((p) => p.split("/").join(sep));

const ALLOWLIST = new Set(
  [
    "services/platform/service-kit/env-config.ts",
    "services/platform/service-kit/__tests__/mail-sender-guard.test.ts",
    "services/platform/notifications/src/modules/providers/__tests__/ses.test.ts",
    "services/platform/notifications/src/modules/providers/__tests__/from.test.ts",
    "services/platform/notifications/src/modules/notifications/__tests__/web-push.test.ts",
  ]
    .map((p) => p.split("/").join(sep))
    .concat(ROOT_SENDERS, SENDER_COPY),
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
      "a sender address belongs in services/platform/service-kit/env-config.ts (envConfig().email.from)",
    ).toEqual([]);
  });

  it("the landing's root senders name only a root address (the account class)", () => {
    for (const rel of ROOT_SENDERS) {
      const addrs = readFileSync(join(REPO, rel), "utf8")
        .split("\n")
        .filter(isHardCodedSender)
        .flatMap((l) => l.match(/[\w.+-]+@(?:[a-z0-9-]+\.)*academorix\.com/gi) ?? []);
      expect(addrs.length, rel).toBeGreaterThan(0);
      for (const a of addrs) expect(a.endsWith("@academorix.com"), `${rel}: ${a}`).toBe(true);
    }
  });

  it("the white-label copy names the address academy mail really leaves from", () => {
    const production = configFor("production", "https://x.test", "production").email.from.academy;
    for (const rel of SENDER_COPY) {
      const addrs =
        readFileSync(join(REPO, rel), "utf8").match(
          /notifications@(?:[a-z0-9-]+\.)*academorix\.com/gi,
        ) ?? [];
      expect(addrs.length, rel).toBeGreaterThan(0);
      for (const a of addrs) expect(a, rel).toBe(production);
    }
  });

  it("every allowlisted file exists (a rename must not leave a stale exemption)", () => {
    for (const rel of ALLOWLIST) expect(statSync(join(REPO, rel)).isFile()).toBe(true);
  });
});
