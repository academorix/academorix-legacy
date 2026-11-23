import { readFileSync } from "node:fs";
import { join } from "node:path";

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
    file: "core.ts",
    calls: [/sender:\s*n\.category === "account" \? "account" : "academy"/, /sender:\s*"academy"/],
  },
  { file: "wiring.ts", calls: [/sender:\s*"academy"/] }, // report + weekly digest
  { file: "lead-messages.ts", calls: [/sender:\s*"academy"/] },
  { file: "email-branding.ts", calls: [/sender:\s*"academy"/] }, // the branding test email
  { file: "marketing-bridge.ts", calls: [/sender:\s*"academy"/] }, // the marketing test send
  {
    // transactional.ts: the staff / founder door (account class: no sender) and the family door.
    file: "transactional.ts",
    calls: [/^\(req\)$/, /sender:\s*"academy"/],
  },
  // The family invite (academy/people) goes through the internal transactional door.
  {
    file: "../../academy/people/invites.ts",
    name: "notifications\\.sendTransactionalEmail",
    calls: [/sender:\s*"academy"/],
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
