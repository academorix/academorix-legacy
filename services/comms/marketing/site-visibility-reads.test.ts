import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * The visibility gate's guard (Website → Visibility): every public (`auth: false`) endpoint of this
 * service is listed below. One that serves the academy website's content (`gated`) must reach the
 * gate (`siteOpenTo` / `siteAudienceFor`, or `gateOpen` / `gateAudience` on a `siteGateFor` read;
 * site-visibility-gate.ts) from its handler, directly or through the functions it calls, so a
 * coming soon, maintenance or locked password site serves none of it. Any other public endpoint
 * says why it is not the site's content. A new public endpoint fails here until it is listed.
 * Pure: reads the source, runs without the Encore runtime.
 */

const GATE = /\b(?:siteOpenTo|siteAudienceFor|gateOpen|gateAudience)\s*\(/;

type Listing = Record<string, "gated" | { open: string }>;

/** `gated`: serves the site's content, so asks the gate. Anything else: why it does not have to. */
const PUBLIC_ENDPOINTS: Listing = {
  "GET /sites/resolve": "gated",
  "GET /sites/data": "gated",
  "GET /sites/news": "gated",
  "GET /sites/news/post": "gated",
  "GET /sites/words": "gated",
  "GET /sites/image": "gated",
  "GET /sites/download/:key": "gated",
  "GET /sites/bar": "gated",
  "GET /sites/search": "gated",
  "GET /sites/forms/config": "gated",
  "POST /sites/forms": "gated",
  "POST /sites/forms/confirm": "gated",
  "POST /sites/forms/resend": "gated",
  "POST /sites/forms/view": "gated",
  "GET /sites/holding": { open: "the holding page itself: what a closed site shows instead" },
  "POST /sites/access": { open: "the password check that earns a visitor's access value" },
  "GET /sites/preview": {
    open: "the editor's own preview grant (a member's token, re-checked in iam), not a visitor",
  },
  "POST /sites/connect/requests": { open: "a plugin asks to connect a shop; grants nothing" },
  "POST /sites/connect/poll": { open: "the plugin reads an admin's answer with its code" },
  "POST /sites/connect/left": { open: "a plugin marks its shop disconnected; answers the same" },
  "GET /sites/widget-access": {
    open: "the sites an embed key may frame on (frame-ancestors), not the site's content",
  },
  "POST /sites/widget-seen": { open: "counts one embedded frame render; answers the same" },
  "POST /public/marketing/website-leads": { open: "the landing's lead fallback, not a site" },
  "* /marketing/unsubscribe/:token": { open: "a marketing email's unsubscribe link" },
  "* /marketing/confirm/:token": { open: "a contact import's double opt-in link" },
  "GET /public/marketing/l/:code": { open: "a marketing short link lookup" },
  "GET /go/l/:code": { open: "a marketing short link redirect" },
  "GET /integrations/meta-ads/callback": {
    open: "Meta's consent screen sends the browser back here (state checked); not a site",
  },
};

interface PublicEndpoint {
  key: string;
  name: string;
  file: string;
  gated: boolean;
}

interface Chunk {
  name: string;
  text: string;
}

/** A top-level declaration starts at column 0; each runs to the next one. */
const TOP = /^(?:export\s+)?(?:async\s+)?(?:function\s+(\w+)|(?:const|let)\s+(\w+))/;
const BOUNDARY =
  /^(?:export\s|async\s|function\s|const\s|let\s|class\s|type\s|interface\s|import\s|\/\*|\/\/)/;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/;

function chunksOf(text: string): Chunk[] {
  const out: Chunk[] = [];
  let current: Chunk | null = null;
  for (const line of text.split("\n")) {
    if (BOUNDARY.test(line)) {
      const m = TOP.exec(line);
      current = m ? { name: m[1] ?? m[2] ?? "", text: "" } : null;
      if (current) out.push(current);
    }
    // Comment lines never count: a comment naming the gate is not a call to it.
    if (current && !COMMENT_LINE.test(line)) current.text += `${line}\n`;
  }
  return out;
}

const ENDPOINT = /^export const (\w+) = api(?:\.raw)?(?:<[^>]*>)?\(\s*\{([^}]*)\}/;

/**
 * Every `auth: false` endpoint in `files`, and whether its handler reaches the gate through the
 * functions it calls (by name: the same file's first, then any file's).
 */
function publicEndpoints(files: { file: string; text: string }[]): PublicEndpoint[] {
  const perFile = files.map((f) => ({ file: f.file, chunks: chunksOf(f.text) }));
  const anywhere = new Map<string, string>();
  for (const f of perFile)
    for (const c of f.chunks) if (!anywhere.has(c.name)) anywhere.set(c.name, c.text);
  const out: PublicEndpoint[] = [];
  for (const f of perFile) {
    const local = new Map(f.chunks.map((c) => [c.name, c.text]));
    for (const c of f.chunks) {
      const m = ENDPOINT.exec(c.text);
      const opts = m?.[2] ?? "";
      if (!m || !/\bauth:\s*false\b/.test(opts)) continue;
      const method = /\bmethod:\s*"([^"]+)"/.exec(opts)?.[1] ?? "?";
      const path = /\bpath:\s*"([^"]+)"/.exec(opts)?.[1] ?? "?";
      const seen = new Set<string>([c.name]);
      const queue = [c.text.slice(m[0].length)];
      let gated = false;
      for (let body = queue.shift(); body !== undefined && !gated; body = queue.shift()) {
        gated = GATE.test(body);
        for (const [, id] of body.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)) {
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const next = local.get(id) ?? anywhere.get(id);
          if (next) queue.push(next);
        }
      }
      out.push({ key: `${method} ${path}`, name: c.name, file: f.file, gated });
    }
  }
  return out;
}

/** What breaks the rule: an unlisted public endpoint, a gated one that never asks, a stale entry. */
function gateProblems(found: PublicEndpoint[], listed: Listing): string[] {
  const problems: string[] = [];
  for (const e of found) {
    const entry = listed[e.key];
    if (!entry) problems.push(`${e.key} (${e.file} ${e.name}) is public and not listed`);
    else if (entry === "gated" && !e.gated)
      problems.push(`${e.key} (${e.file} ${e.name}) serves site content without asking the gate`);
  }
  const keys = new Set(found.map((e) => e.key));
  for (const k of Object.keys(listed)) if (!keys.has(k)) problems.push(`${k} is listed but gone`);
  return problems;
}

function sources(): { file: string; text: string }[] {
  return readdirSync(__dirname)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"))
    .map((file) => ({ file, text: readFileSync(join(__dirname, file), "utf8") }));
}

describe("every public read of the site's content asks the visibility gate", () => {
  it("lists every public endpoint of this service, and each gated one reaches the gate", () => {
    const found = publicEndpoints(sources());
    expect(found.length).toBeGreaterThanOrEqual(Object.keys(PUBLIC_ENDPOINTS).length);
    expect(found.find((e) => e.key === "GET /sites/bar")).toMatchObject({ gated: true });
    expect(gateProblems(found, PUBLIC_ENDPOINTS)).toEqual([]);
  });
});

describe("the guard itself (fixtures)", () => {
  const leak = [
    `import { api } from "encore.dev/api";`,
    `/** A public read of the site's content. */`,
    `export const leak = api(`,
    `  { expose: true, auth: false, method: "GET", path: "/sites/leak" },`,
    `  async (req: { host: string }) => ({ doc: await readDoc(req.host) }),`,
    `);`,
    `async function readDoc(host: string) {`,
    `  // siteOpenTo(host) is what this should have asked`,
    `  return host;`,
    `}`,
  ].join("\n");
  const asked = leak.replace(
    "  return host;",
    "  if (!(await siteOpenTo(host))) return null;\n  return host;",
  );
  const listed: Listing = { "GET /sites/leak": "gated" };

  it("fails a gated endpoint whose handler never reaches the gate (a comment does not count)", () => {
    const found = publicEndpoints([{ file: "leak.ts", text: leak }]);
    expect(found).toEqual([
      { key: "GET /sites/leak", name: "leak", file: "leak.ts", gated: false },
    ]);
    expect(gateProblems(found, listed)).toEqual([
      "GET /sites/leak (leak.ts leak) serves site content without asking the gate",
    ]);
  });

  it("passes one that asks through a helper, in its own file or another", () => {
    expect(gateProblems(publicEndpoints([{ file: "leak.ts", text: asked }]), listed)).toEqual([]);
    const [endpoint, helper] = asked.split("async function readDoc");
    expect(
      gateProblems(
        publicEndpoints([
          { file: "leak.ts", text: endpoint ?? "" },
          { file: "helper.ts", text: `export async function readDoc${helper ?? ""}` },
        ]),
        listed,
      ),
    ).toEqual([]);
  });

  it("fails a public endpoint nobody listed and a listed one that is gone; ignores signed-in ones", () => {
    const raw = leak.replace("= api(", "= api.raw(").replace("/sites/leak", "/sites/other");
    const signedIn = leak.replace("auth: false", "auth: true").replace("/sites/leak", "/sites/me");
    expect(
      gateProblems(
        publicEndpoints([
          { file: "raw.ts", text: raw },
          { file: "me.ts", text: signedIn },
        ]),
        listed,
      ),
    ).toEqual([
      "GET /sites/other (raw.ts leak) is public and not listed",
      "GET /sites/leak is listed but gone",
    ]);
  });
});
