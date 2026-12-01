import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * ACA-2163: every academy send path names its sender class, so the mail leaves from the sending
 * subdomain. Dropping `sender` falls back to the default (academy only when a from-name is set,
 * else the root), which would put an academy's mail back on the root domain, or a fallback-frame
 * academy's mail (no from-name) there silently. The paths with a behavioural test (lead messages,
 * report and weekly digests, family email, sign-in mail) are also checked in their own tests; this
 * pins every `sendEmail(` call site by shape, so a new or edited one fails here until it is
 * classified.
 */

/** The text of every `<name>(...)` call in a file, balanced on parentheses. */
function sendEmailCalls(file: string, name = "sendEmail"): string[] {
  const src = readFileSync(join(__dirname, file), "utf8");
  const out: string[] = [];
  const re = new RegExp(`\\b${name}\\(`, "g");
  for (let m = re.exec(src); m; m = re.exec(src)) {
    // Skip an import or a definition: those are not followed by a call at this position.
    let depth = 0;
    let i = m.index + m[0].length - 1;
    const start = i;
    for (; i < src.length; i += 1) {
      if (src[i] === "(") depth += 1;
      else if (src[i] === ")" && --depth === 0) break;
    }
    out.push(src.slice(start, i + 1));
  }
  return out;
}

const CASES: { file: string; calls: RegExp[]; name?: string }[] = [
  {
    // core.ts: attemptOn (a delivery) and the notification digest batch.
    file: "../modules/notifications/services/core.service.ts",
    calls: [/sender:\s*n\.category === "account" \? "account" : "academy"/, /sender:\s*"academy"/],
  },
  { file: "../modules/notifications/listeners/wiring.listener.ts", calls: [/sender:\s*"academy"/] }, // report + weekly digest
  {
    file: "../modules/notifications/listeners/lead-messages.listener.ts",
    calls: [/sender:\s*"academy"/],
  },
  {
    file: "../modules/notifications/actions/email-branding.action.ts",
    calls: [/sender:\s*"academy"/],
  }, // the branding test email
  {
    file: "../modules/notifications/actions/marketing-bridge.action.ts",
    calls: [/sender:\s*"academy"/],
  }, // the marketing test send
  {
    // transactional.ts: the staff / founder door (account class: no sender) and the family door.
    file: "../modules/notifications/actions/transactional.action.ts",
    calls: [/^\(req\)$/, /sender:\s*"academy"/],
  },
  // The family invite (academorix/people) goes through the internal transactional door.
  {
    file: "../../../../academorix/academy/people/src/modules/family_invites/actions/invites.action.ts",
    name: "notifications\\.sendTransactionalEmail",
    // The sender class and the academy's verified reply-to (the branding read above it).
    calls: [/(?=[\s\S]*sender:\s*"academy")(?=[\s\S]*replyTo:\s*branding\?\.email\.replyTo)/],
  },
];

describe("sender class at every send path (ACA-2163)", () => {
  for (const { file, calls, name } of CASES) {
    it(`${file}: ${calls.length} send call(s), each classified`, () => {
      const found = sendEmailCalls(file, name);
      expect(found).toHaveLength(calls.length);
      calls.forEach((re, i) => expect(found[i]).toMatch(re));
    });
  }
});

/*
 * The account side of the pin. `sendTransactionalEmail` is the door for ACCOUNT mail (sign-in,
 * verification, staff invites, founder, support, billing notices): from the root domain. Only the
 * family invite (academorix/people) is academy mail. A caller that set `sender: "academy"` anywhere
 * else would move sign-in or security mail to the sending subdomain, whose reputation academy
 * complaints own. This scans every non-test source that calls the door.
 */
const ACADEMY_CALLERS = new Set(
  ["academorix/people/src/modules/family_invites/actions/invites.action.ts"].map((p) =>
    p.split("/").join(sep),
  ),
);
const SERVICES = join(__dirname, "../../../..");

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "encore.gen" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* sources(p);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts")) yield p;
  }
}

describe("account mail stays on the root (ACA-2163)", () => {
  const callers = [...sources(SERVICES)]
    .map((f) => ({ rel: relative(SERVICES, f), src: readFileSync(f, "utf8") }))
    .filter(({ src }) => /\bsendTransactionalEmail\b/.test(src));

  it("finds the known callers (so the scan cannot go quiet)", () => {
    const rels = callers.map((c) => c.rel.split(sep).join("/"));
    for (const known of [
      "platform/iam/src/modules/staff_invites/actions/invites.action.ts",
      "platform/iam/src/modules/staff_invites/actions/invite-reminders.action.ts",
      "id/identity/src/modules/identity/services/mailer.service.ts",
      "platform/support/src/modules/support_access/services/notify.service.ts",
      "platform/support/src/modules/support/actions/help.action.ts",
      "platform/support/src/modules/support/actions/operator-console.action.ts",
      "platform/support/src/modules/support/actions/academy-invites.action.ts",
      "platform/tenancy/src/modules/reply_to/actions/reply-to.action.ts",
      "platform/tenancy/src/modules/tenancy/actions/signup.action.ts",
      "academorix/people/src/modules/family_invites/actions/invites.action.ts",
    ])
      expect(rels, known).toContain(known);
  });

  it("no caller but the family invite sets sender: academy", () => {
    const offenders = callers
      .filter(
        ({ rel, src }) =>
          !rel.endsWith(
            `platform${sep}notifications${sep}src${sep}modules${sep}notifications${sep}actions${sep}transactional.ts`,
          ) &&
          !ACADEMY_CALLERS.has(rel) &&
          /\bsender\s*:\s*["']academy["']/.test(src),
      )
      .map((c) => c.rel);
    expect(
      offenders,
      "only academorix/people/src/modules/family_invites/actions/invites.action.ts may send academy-class mail here",
    ).toEqual([]);
  });

  it("the one allowlisted caller really does (a rename cannot leave a stale exemption)", () => {
    for (const rel of ACADEMY_CALLERS)
      expect(callers.find((c) => c.rel === rel)?.src).toMatch(/sender\s*:\s*"academy"/);
  });
});
