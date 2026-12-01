/**
 * ACA-2952 u5 (CTO 1 Dec 2026): the certificate QR (`/c/<token>`) stays in the path BY DESIGN, on
 * one condition: it opens ONLY the certificate's public face, the name as printed, the award, the
 * date and the academy (with the status and the certificate's own number, both on the paper). No
 * profile, contact or other record. This proves it for the route's whole read path:
 *
 *   /c/<token>  certificateTokenRoute (components/land/routes/certificate-route.tsx)
 *     -> checkToken (src/functions/recognition/server.function.ts)
 *     -> getCertificateByToken (src/functions/recognition/client.function.ts), which keeps only the public face
 *     -> viewOf, which hands the page `outcome.answer` and nothing else.
 *
 * Whatever the service answers (a person's email, phone, birth date, an athlete id, a profile link,
 * a guardian, a group, a photo, nested anywhere), the page receives the public face only.
 * The allow-list entry is `by-design`, ruling `certificate-qr` (packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const C = await import("../../src/functions/recognition/client.function.ts");

const ORIGIN = "https://api.example.test";
const TOKEN = "7Gk2Qx9fT4mWz8LbQ1xZ3a";

/** The public face: every key the page may receive, by level. */
const FACE = {
  "": ["status", "award", "academy", "issuedOn", "revokedOn", "number", "holder"],
  award: ["kind", "title"],
  academy: ["name", "verified"],
  holder: ["name"],
};

/** Every object key of `value`, with the path of the object it sits in (`""` = the top). */
function keysByLevel(value, at = "", out = []) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value)) {
    out.push([at, k]);
    keysByLevel(v, at ? `${at}.${k}` : k, out);
  }
  return out;
}

/** A service answer stuffed with personal and record data at every level. */
function hostile(status) {
  return {
    status,
    award: {
      kind: "Player of the Month",
      title: "Player of the Month: October",
      athleteId: "ath_0000000000000000000001",
      coachEmail: "coach@example.test",
    },
    academy: {
      name: "Example Academy",
      verified: true,
      email: "front-desk@example.test",
      phone: "+971500000000",
      address: "1 Example Street",
      tenantId: "ten_0000000000000000000001",
    },
    issuedOn: "2026-10-31",
    revokedOn: "2026-11-15",
    number: "ELT-2026-0481",
    holder: {
      name: "Zayd Example",
      email: "zayd@example.test",
      phone: "+971500000001",
      dob: "2016-01-01",
      photoUrl: "https://files.example.test/p.jpg",
      guardian: { name: "Parent Example", phone: "+971500000002" },
    },
    athleteId: "ath_0000000000000000000001",
    profileUrl: "https://console.example.test/athletes/ath_1",
    group: "U10 Boys",
    ageBand: "U10",
    medical: { allergies: "nuts" },
    contact: { email: "family@example.test" },
    attendance: [{ on: "2026-10-01", present: true }],
  };
}

function stub(body) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { calls, deps: { origin: ORIGIN, fetch } };
}

for (const status of ["valid", "revoked"])
  test(`/c/: a ${status} certificate's answer carries only the public face, whatever the service sends`, async () => {
    const { deps } = stub(hostile(status));
    const out = await C.getCertificateByToken(deps, TOKEN);
    assert.equal(out.kind, "answer");
    for (const [at, key] of keysByLevel(out.answer))
      assert.ok(
        FACE[at]?.includes(key),
        `the /c/ answer carries "${at ? `${at}.` : ""}${key}", which is not the public face`,
      );
    assert.deepEqual(out.answer, {
      status,
      award: { kind: "Player of the Month", title: "Player of the Month: October" },
      academy: { name: "Example Academy", verified: true },
      number: "ELT-2026-0481",
      issuedOn: "2026-10-31",
      ...(status === "revoked" ? { revokedOn: "2026-11-15" } : {}),
      holder: { name: "Zayd Example" },
    });
    // Nothing personal survives anywhere in the answer, as a value either.
    const text = JSON.stringify(out.answer);
    for (const leak of ["@example.test", "+97150", "2016-01-01", "ath_", "ten_", "U10", "nuts"])
      assert.ok(!text.includes(leak), `the /c/ answer leaks ${leak}`);
  });

test("/c/: an unknown token is not_found with nothing else", async () => {
  const { deps } = stub({ ...hostile("not_found"), status: "not_found" });
  assert.deepEqual(await C.getCertificateByToken(deps, TOKEN), {
    kind: "answer",
    answer: { status: "not_found" },
  });
});

test("/c/ route: the page reads the token through getCertificateByToken and hands on the answer only", () => {
  const route = readFileSync(join(WEB, "src/components/land/routes/certificate-route.tsx"), "utf8");
  const server = readFileSync(join(WEB, "src/functions/recognition/server.function.ts"), "utf8");
  // The /c/<token> page's only read is checkToken(token)…
  const tokenRoute = route.slice(route.indexOf("export function certificateTokenRoute"));
  assert.match(tokenRoute, /const outcome = await checkToken\(token\);/);
  assert.match(tokenRoute, /view=\{viewOf\(outcome, "token", undefined\)\}/);
  // …which is getCertificateByToken, the function proven above…
  assert.match(
    server,
    /export const checkToken = \(token: string\): Promise<CheckOutcome> => byToken\(deps\(\), token\);/,
  );
  assert.match(server, /getCertificateByToken as byToken/);
  // …and viewOf passes `outcome.answer` itself, adding only the page's own fields.
  assert.match(
    route,
    /return \{ kind: "answer", via, number, answer: outcome\.answer, checkedAt: new Date\(\) \};/,
  );
});
