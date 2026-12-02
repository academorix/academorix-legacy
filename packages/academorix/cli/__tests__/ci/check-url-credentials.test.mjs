#!/usr/bin/env node
/* Tests for check-url-credentials.mjs (ACA-2952, apps/academorix/docs/src/internal/standards/security.md): node:test, temp
 * directories and the real tree. The last test is the gate: the repository holds no credential in a
 * URL path or query that the allow-list does not name with a reason. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CLASSES,
  REMOVE_AFTER_PENDING,
  compare,
  isCredentialName,
  overdueEntries,
  readAllowList,
  scan,
  segmentsInPath,
  sitesInText,
} from "../../src/core/scripts/check/check-url-credentials.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "..", "..", "..");
const script = join(here, "../../src/core/scripts/check/check-url-credentials.mjs");
const allowPath = join(here, "../../src/core/scripts/check/url-credentials-allowlist.json");

const found = (text) => sitesInText(text).map((s) => `${s.kind} ${s.name}`);

/** A temp repository with `files` ({ path: text }) and an optional allow-list. */
function tree(files, entries) {
  const dir = mkdtempSync(join(tmpdir(), "url-credentials-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  if (entries) {
    mkdirSync(join(dir, "packages/academorix/cli/src/core/scripts/check"), { recursive: true });
    writeFileSync(
      join(dir, "packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json"),
      JSON.stringify({ entries }),
    );
  }
  return dir;
}

const run = (dir) => spawnSync(process.execPath, [script, "--root", dir], { encoding: "utf8" });

test("a credential word alone or as the last word of a longer name", () => {
  for (const name of [
    "code",
    "token",
    "secret",
    "key",
    "otp",
    "pin",
    "password",
    "signature",
    "inviteToken",
    "invite_token",
    "reset-code",
    "RESET_CODE",
    "clientSecret",
    "apiKey",
    "api_key",
    "accessKey",
    "kioskPin",
    "Token",
  ])
    assert.equal(isCredentialName(name), true, name);
  for (const name of [
    "monkey",
    "zipcode",
    "keyId",
    "tokens",
    "spin",
    "sportKey",
    "cacheKey",
    "sortKey",
    "id",
    "state",
    "lang",
    "",
  ])
    assert.equal(isCredentialName(name), false, name);
});

test("flags a credential in a route path, in any router or API declaration", () => {
  assert.deepEqual(found(`{ path: "i/:code", element: <X /> }`), ["route-param code"]);
  assert.deepEqual(found(`api({ method: "GET", path: "/public/shares/:token" })`), [
    "route-param token",
  ]);
  assert.deepEqual(found("const u = `/feeds/:feedId/:token.ics`;"), ["route-param token"]);
  assert.deepEqual(found(`api.raw({ path: "/files/*key" })`), ["route-param key"]);
  assert.deepEqual(found(`{ path: "/invites/:inviteToken/accept" }`), ["route-param inviteToken"]);
});

test("flags a credential query key: strings, URLSearchParams, query objects, Encore and Expo params", () => {
  assert.deepEqual(found("const link = `${base}/reset-password?token=${token}`;"), [
    "query-key token",
  ]);
  assert.deepEqual(found(`const u = "/connect/wp?state=x&code=" + c;`), ["query-key code"]);
  assert.deepEqual(found(`url.searchParams.set("token", t);`), ["query-key token"]);
  assert.deepEqual(found(`const v = params.get('otp');`), ["query-key otp"]);
  assert.deepEqual(found("u.searchParams.append(`signature`, s);"), ["query-key signature"]);
  assert.deepEqual(found(`const t = req.query?.token;`), ["query-key token"]);
  assert.deepEqual(found(`const raw = (await searchParams).token;`), ["query-key token"]);
  assert.deepEqual(found(`interface R { token?: Query<string>; scope: Query<"scope"> }`), [
    "query-key token",
  ]);
  assert.deepEqual(
    found(`const { code } = useLocalSearchParams<{ id: string; code: string }>();`),
    ["query-key code"],
  );
  assert.deepEqual(found(`const p = useGlobalSearchParams<{ password?: string }>();`), [
    "query-key password",
  ]);
});

test("never flags the fragment form, other keys, comments or cache keyspaces", () => {
  assert.deepEqual(found("const link = `${base}/reset-password#token=${token}`;"), []);
  assert.deepEqual(found(`const link = fragmentLink(base, "/invite/accept", { code });`), []);
  assert.deepEqual(found(`const u = "/x?lang=ar&state=s&sportKey=football";`), []);
  assert.deepEqual(found(`{ path: "/r/:id" }, { path: "/x/:keyId" }`), []);
  assert.deepEqual(found(`const u = "https://api.example.com:443/v1";`), []);
  assert.deepEqual(found(`// the old link was /i/:code?token=x`), []);
  assert.deepEqual(found(`/**\n * GET /public/shares/:token (see api-shares.ts)\n */`), []);
  assert.deepEqual(found(`x(); /* a wildcard comment */ y();`), []);
  assert.deepEqual(found(`  keyPattern: "identity/signup/:bucket/:key/:window",`), []);
  assert.deepEqual(found(`const sig = "https://x.example/a?b=1"; // ?token= in a comment`), []);
});

test("reports the line of each site", () => {
  const sites = sitesInText(`const a = 1;\nconst b = "/x?token=" + t;\n{ path: "/y/:code" }`);
  assert.deepEqual(
    sites.map((s) => [s.line, s.kind, s.name]),
    [
      [2, "query-key", "token"],
      [3, "route-param", "code"],
    ],
  );
});

test("flags a file-system route segment named for a credential, under a route folder only", () => {
  assert.deepEqual(
    segmentsInPath("apps/academorix/landing/src/app/[locale]/join/[token]/page.tsx"),
    [{ kind: "route-segment", name: "token" }],
  );
  assert.deepEqual(segmentsInPath("apps/academorix/mobile/src/app/s/[token].tsx"), [
    { kind: "route-segment", name: "token" },
  ]);
  assert.deepEqual(segmentsInPath("apps/sites/sites/src/app/x/[...key]/route.ts"), [
    { kind: "route-segment", name: "key" },
  ]);
  assert.deepEqual(segmentsInPath("apps/academorix/landing/src/app/x/[[...code]]/page.tsx"), [
    { kind: "route-segment", name: "code" },
  ]);
  assert.deepEqual(segmentsInPath("apps/academorix/landing/src/app/[locale]/r/[id]/page.tsx"), []);
  assert.deepEqual(segmentsInPath("services/platform/service-kit/[token]/x.ts"), []);
});

test("a new credential in a URL fails; a listed one passes; a second one in a listed file fails", () => {
  const files = {
    "apps/academorix/console/src/app/router.tsx": `export const r = [{ path: "i/:code" }];\n`,
    "services/platform/x/api.ts": `export const p = "/x/:token";\n`,
  };
  const entry = {
    file: "apps/academorix/console/src/app/router.tsx",
    kind: "route-param",
    name: "code",
    count: 1,
    class: "legacy",
    reason: "the old invite path, redirected once to the fragment form",
  };
  const dir = tree(files, [entry]);
  try {
    const sites = scan(dir);
    assert.deepEqual(
      sites.map((s) => `${s.file}:${s.line} ${s.kind} ${s.name}`),
      [
        "apps/academorix/console/src/app/router.tsx:1 route-param code",
        "services/platform/x/api.ts:1 route-param token",
      ],
    );
    const { unlisted, over, stale } = compare(sites, [entry]);
    assert.deepEqual(
      unlisted.map((s) => s.file),
      ["services/platform/x/api.ts"],
    );
    assert.deepEqual(over, []);
    assert.deepEqual(stale, []);
    const r = run(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /services\/platform\/x\/api\.ts:1 {2}route-param "token"/);
    assert.match(r.stderr, /fragment/);

    // A second `:code` in the listed file (on its own line: one line counts once) is over its count.
    writeFileSync(
      join(dir, "apps/academorix/console/src/app/router.tsx"),
      `export const r = [\n  { path: "i/:code" },\n  { path: "j/:code" },\n];\n`,
    );
    writeFileSync(join(dir, "services/platform/x/api.ts"), `export const p = "/x/:id";\n`);
    const r2 = run(dir);
    assert.equal(r2.status, 1);
    assert.match(r2.stderr, /2 sites, the allow-list says 1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("passes when every site is listed, and names a stale entry without failing", () => {
  const dir = tree(
    {
      "apps/academorix/landing/src/app/[locale]/live/[token]/page.tsx": `export default function P() { return null; }\n`,
      "apps/academorix/landing/src/functions/x.ts": `export const ok = "/x#token=" + t;\n`,
      "apps/academorix/landing/src/functions/x.test.ts": `const t = "/x?token=1";\n`,
      "services/platform/service-kit/fixtures/a.ts": `const t = "/x?token=1";\n`,
    },
    [
      {
        file: "apps/academorix/landing/src/app/[locale]/live/[token]",
        kind: "route-segment",
        name: "token",
        count: 1,
        class: "C2",
        reason: "public live scoreboard, counts and team names only",
      },
      {
        file: "services/gone.ts",
        kind: "query-key",
        name: "token",
        count: 1,
        class: "legacy",
        reason: "removed since; the entry is stale",
      },
    ],
  );
  try {
    const r = run(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(
      r.stdout,
      /stale allow-list entry \(delete it\): services\/gone\.ts query-key token/,
    );
    assert.match(r.stdout, /1 sites, every one listed with a reason/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("refuses an allow-list entry with no reason, an unknown class, a harmless name or a duplicate", () => {
  const base = {
    file: "a.ts",
    kind: "query-key",
    name: "token",
    count: 1,
    class: "P",
    reason: "a long enough reason here",
  };
  const bad = [
    [{ ...base, reason: "" }, /reason/],
    [{ ...base, class: "fine" }, /class/],
    [{ ...base, name: "lang" }, /name/],
    [{ ...base, kind: "path" }, /kind/],
    [{ ...base, count: 0 }, /count/],
    // CTO rulings (1 Dec 2026): a by-design entry names its ruling, a capability entry its route.
    [{ ...base, class: "by-design" }, /ruling/],
    [{ ...base, class: "by-design", ruling: "nowhere" }, /ruling/],
    [{ ...base, class: "capability" }, /route/],
    [{ ...base, class: "capability", route: "not-a-route" }, /route/],
    [{ ...base, class: "legacy", removeAfter: "after the release" }, /removeAfter/],
  ];
  for (const [entry, message] of bad) {
    const dir = tree({}, [entry]);
    try {
      assert.throws(
        () =>
          readAllowList(
            join(
              dir,
              "packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json",
            ),
          ),
        message,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const dir = tree({}, [base, { ...base }]);
  try {
    assert.throws(
      () =>
        readAllowList(
          join(
            dir,
            "packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json",
          ),
        ),
      /listed twice/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a ruling's reason, a capability route and a dated removal (CTO rulings, 1 Dec 2026)", () => {
  const entry = (extra) => ({
    file: "a.ts",
    kind: "query-key",
    name: "token",
    count: 1,
    reason: "a long enough reason here",
    ...extra,
  });
  const write = (data) => {
    const dir = mkdtempSync(join(tmpdir(), "url-credentials-"));
    mkdirSync(join(dir, "packages/academorix/cli/src/core/scripts/check"), { recursive: true });
    writeFileSync(
      join(dir, "packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json"),
      JSON.stringify(data),
    );
    return dir;
  };
  const good = {
    rulings: { "pickup-qr": { reason: "single use, short expiry, no page" } },
    entries: [
      entry({ class: "by-design", ruling: "pickup-qr" }),
      entry({ file: "b.ts", class: "capability", route: "player-card-share" }),
      entry({ file: "c.ts", class: "legacy", removeAfter: REMOVE_AFTER_PENDING }),
      entry({ file: "d.ts", class: "legacy", removeAfter: "2027-01-31" }),
    ],
  };
  let dir = write(good);
  try {
    const entries = readAllowList(
      join(dir, "packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json"),
    );
    assert.equal(entries.length, 4);
    // A pending date is never overdue; a set date is, the day after it.
    assert.deepEqual(overdueEntries(entries, "2027-01-31"), []);
    assert.deepEqual(
      overdueEntries(entries, "2027-02-01").map((e) => e.file),
      ["d.ts"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  dir = write({ ...good, rulings: { "pickup-qr": { reason: "" } } });
  try {
    assert.throws(
      () =>
        readAllowList(
          join(
            dir,
            "packages/academorix/cli/src/core/scripts/check/url-credentials-allowlist.json",
          ),
        ),
      /ruling "pickup-qr"/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the repository's allow-list carries the CTO's rulings (1 Dec 2026)", () => {
  const entries = readAllowList(allowPath);
  const of = (file, name) => entries.find((e) => e.file === file && e.name === name);
  // Row 14 moved to the fragment (ACA-2989); the older query read ends 30 days after the app release.
  const row14 = of("apps/academorix/mobile/src/app/support/enter.tsx", "token");
  assert.equal(row14.class, "legacy");
  assert.equal(row14.removeAfter, REMOVE_AFTER_PENDING);
  assert.match(row14.reason, /moved in ACA-2989/);
  // F12: the Better Auth query token ends 30 days after the app release.
  for (const file of [
    "services/id/identity/src/modules/identity/actions/password-policy.action.ts",
    "services/id/identity/src/modules/identity/services/unproven-access.service.ts",
  ]) {
    assert.equal(of(file, "token").removeAfter, REMOVE_AFTER_PENDING, file);
    assert.match(
      of(file, "token").reason,
      /remove after <app release date \+ 30d>; date set at release/,
    );
  }
  // No by-design or capability flow is left waiting on a decision.
  for (const e of entries.filter((x) => x.class === "C2"))
    assert.match(e.reason, /Audit row 19/, `${e.file}: only the live scoreboard is unruled`);
});

test("the repository: no credential in a URL path or query beyond the reviewed allow-list", () => {
  const entries = readAllowList(allowPath);
  for (const e of entries) assert.ok(Object.hasOwn(CLASSES, e.class), e.file);
  const { unlisted, over } = compare(scan(root), entries);
  assert.deepEqual(
    unlisted.map((s) => `${s.file}:${s.line} ${s.kind} ${s.name}`),
    [],
    "carry the value in the fragment (#token=…) and POST it to an exchange; see apps/academorix/docs/src/internal/standards/security.md",
  );
  assert.deepEqual(
    over.map(
      (o) =>
        `${o.entry.file} ${o.entry.kind} ${o.entry.name}: ${o.sites.length} > ${o.entry.count}`,
    ),
    [],
  );
});
