import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";

import { test as base } from "@playwright/test";

/*
 * A small, local stand-in for ONE academy site, so a real browser can run the REAL widgets loader the
 * way a customer's own website would (feature audit ST-9, SI36).
 *
 * What is real (read from the repository, never copied here):
 *   - apps/sites/renderer/public/embed/v1/loader.js and v<latest>/loader.js   the loader a host page includes
 *   - apps/sites/renderer/public/embed/v1/frame.js                            the script inside a widget frame
 *   - apps/sites/renderer/public/embed/versions.json                          the pinned file's integrity hash
 *   - apps/sites/renderer/src/functions/security-headers.function.mjs `responseHeaders`              the headers of a frame answer
 *
 * What is a stand-in (the part that needs the whole platform): the frame DOCUMENT. The real one is the
 * Next route app/embed/[locale]/[widget] behind the Cloudflare Worker, which asks the marketing API for
 * the published site and the key's allowed sites. Here the document is a few lines of HTML with the same
 * contract the real one keeps (`<html data-embed data-parent-origin>`, `[data-embed-root][data-embed-id]`,
 * the real frame.js, a native form that posts to the frame's own address), and the framing rule of
 * lib/embed.ts `withEmbedHeaders` is repeated in one function: `frame-ancestors 'none'` and
 * `X-Frame-Options: DENY` unless a valid key is in the address AND the embedding page's origin is on
 * that key's allowed sites, then `frame-ancestors <that origin>` and no X-Frame-Options.
 *
 * Three origins, so every message and frame crosses a real origin boundary:
 *   frame site     http://127.0.0.1:<port>   the academy's own site (the loader and the frames)
 *   allowed host   http://localhost:<port>   a customer's website that IS on the key's allowed sites
 *   other host     http://localhost:<port>   a website that is NOT
 */

const SITES = fileURLToPath(new URL("../../../../../../sites/", import.meta.url));
const EMBED = `${SITES}public/embed/`;

/** A publishable key in the shape the loader accepts (= WIDGET_KEY_PATTERN); made up, opens nothing. */
export const KEY = `pk_test_ae1_${"x".repeat(32)}`;
const KEY_SHAPE = /^pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}$/;

const WIDGETS = [
  "timetable",
  "programmes",
  "open-day",
  "trial",
  "branches",
  "results",
  "register",
  "enquiry",
];
const FRAME_PATH = /^\/(?:([A-Za-z]{2,3}(?:-[A-Za-z]{2,4})?)\/)?~embed\/([a-z-]{1,24})$/;

/** The height the stand-in frame's root has: frame.js reports it as a `resize` message. */
export const FRAME_HEIGHT = 333;

export interface VersionsFile {
  latest: string;
  versions: Record<string, string>;
}

/** One request that reached the frame site. */
export interface Hit {
  method: string;
  path: string;
  query: URLSearchParams;
  referer: string | null;
  fetchDest: string | null;
  fetchSite: string | null;
  contentType: string | null;
  status: number;
  csp: string | null;
  xFrameOptions: string | null;
  body: string;
}

export interface WidgetSite {
  /** `http://127.0.0.1:<port>`: the academy site. */
  frameOrigin: string;
  /** The customer's website the key allows. */
  allowedOrigin: string;
  /** A website the key does not allow. */
  otherOrigin: string;
  /** What the loader (versions.json) says is the latest and the pinned file's integrity. */
  versions: VersionsFile;
  /** Every request the frame site answered since the test began. */
  hits: Hit[];
  /** Registers a host page; returns its URL on the allowed or the other host. */
  page: (html: string, on?: "allowed" | "other") => string;
  /** The host page a customer would write. */
  hostPage: (o?: HostPageOptions) => string;
}

export interface HostPageOptions {
  /** `v1` (latest 1.x) or `v<version>` (pinned, with its integrity hash). Default `v1`. */
  loader?: string;
  /** The `data-key`: a string, or null for none. Default: the made-up valid key. */
  key?: string | null;
  /** The widget element's attributes, besides the widget name. */
  attrs?: Record<string, string>;
  widget?: string;
  /** The child link the visitor sees until the frame is ready. */
  link?: string;
  /** `<html lang>` of the host page. */
  htmlLang?: string;
  /** Extra markup after the widget (a spoofing frame, say). */
  extra?: string;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const originOf = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
};

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(Buffer.from(c as Uint8Array));
  return Buffer.concat(chunks).toString("utf8");
}

/** The loader's words (`/embed/v1/words`): only what the loader reads. */
const WORDS = {
  open: Object.fromEntries(WIDGETS.map((w) => [w, "Open"])),
  title: Object.fromEntries(WIDGETS.map((w) => [w, `Widget ${w}`])),
  close: "Close",
  down: "This does not open here.",
  still: "Use the link instead.",
  fail: {
    wrong: "Not set up for this site.",
    wrongReg: "Registration is not set up for this site.",
    wrongAsk: "Questions are not set up for this site.",
    wrongTrial: "Trials are not set up for this site.",
    downReg: "Registration is not available.",
    downAsk: "Questions are not available.",
    downTrial: "Trials are not available.",
    stillReg: "Use the link to register.",
    stillAsk: "Use the link to ask.",
    stillTrial: "Use the link to book.",
  },
};

export async function startWidgetSite(): Promise<{ site: WidgetSite; close: () => Promise<void> }> {
  if (!existsSync(`${EMBED}versions.json`) || !existsSync(`${SITES}security-headers.mjs`)) {
    throw new Error(
      `apps/sites/renderer has no public/embed/versions.json or security-headers.mjs at ${SITES}: ` +
        "this check needs the sites-revamp pieces (the widgets loader 1.2.0) in the tree.",
    );
  }
  const versions = JSON.parse(readFileSync(`${EMBED}versions.json`, "utf8")) as VersionsFile;
  const security = (await import(pathToFileURL(`${SITES}security-headers.mjs`).href)) as {
    responseHeaders: (appEnv: string, pathname: string) => Record<string, string>;
  };

  const hits: Hit[] = [];
  /** The parent origin a frame id was framed for, so the native form post's answer is framable too. */
  const parentOf = new Map<string, string>();
  const allowedSites = new Set<string>();
  const hostPages: Record<"allowed" | "other", Map<string, string>> = {
    allowed: new Map(),
    other: new Map(),
  };
  let pageCounter = 0;

  const send = (
    res: ServerResponse,
    status: number,
    headers: Record<string, string>,
    body = "",
  ) => {
    res.writeHead(status, headers);
    res.end(body);
  };

  const frameDocument = (
    widget: string,
    id: string | null,
    action: string,
    sent: boolean,
  ): string => {
    const root = `data-embed-root${id ? ` data-embed-id="${esc(id)}"` : ""}`;
    const form = `<form method="post" action="${esc(action)}" aria-label="Ask us a question">
      <label for="q">Your question</label>
      <input id="q" name="question" type="text" autocomplete="off" />
      <input type="hidden" name="id" value="${esc(id ?? "")}" />
      <button type="submit">Send question</button>
    </form>`;
    return `<!doctype html>
<html data-embed lang="en" dir="ltr" data-parent-origin="@PARENT@">
<head><meta charset="utf-8" /><title>${esc(widget)} · Elite Sports</title></head>
<body class="st-embed"><div ${root} style="display:block;height:${FRAME_HEIGHT}px;overflow:hidden">
${sent ? "<h2>Question sent</h2><p>We have your question.</p>" : form}
</div><script defer src="/embed/v1/frame.js"></script></body></html>`;
  };

  const frameSite = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://frame.invalid");
    const hit: Hit = {
      method: req.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      referer: (req.headers.referer as string | undefined) ?? null,
      fetchDest: (req.headers["sec-fetch-dest"] as string | undefined) ?? null,
      fetchSite: (req.headers["sec-fetch-site"] as string | undefined) ?? null,
      contentType: (req.headers["content-type"] as string | undefined) ?? null,
      status: 0,
      csp: null,
      xFrameOptions: null,
      body: "",
    };
    const done = (status: number, headers: Record<string, string>, body = "") => {
      hit.status = status;
      hit.csp = headers["Content-Security-Policy"] ?? null;
      hit.xFrameOptions = headers["X-Frame-Options"] ?? null;
      hits.push(hit);
      send(res, status, headers, body);
    };

    // The loader and its words: public, any page may read them (public/_headers: /embed/*).
    const publicHeaders = {
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    };
    if (url.pathname === "/embed/v1/words") {
      return done(
        200,
        { ...publicHeaders, "Content-Type": "application/json; charset=utf-8" },
        JSON.stringify(WORDS),
      );
    }
    const file = /^\/embed\/(v1|v\d+\.\d+\.\d+)\/(loader|frame)\.js$/.exec(url.pathname);
    if (file) {
      const path = `${EMBED}${file[1]}/${file[2]}.js`;
      if (!existsSync(path)) return done(404, publicHeaders);
      return done(
        200,
        { ...publicHeaders, "Content-Type": "text/javascript; charset=utf-8" },
        readFileSync(path, "utf8"),
      );
    }
    // A page that only tries to talk to the host through the loader's channel (the spoof check).
    if (url.pathname === "/spoof") {
      return done(
        200,
        { "Content-Type": "text/html; charset=utf-8" },
        "<!doctype html><title>spoof</title>",
      );
    }

    const m = FRAME_PATH.exec(url.pathname);
    if (!m || !WIDGETS.includes(m[2] ?? ""))
      return done(404, { "Content-Type": "text/plain" }, "not found");
    // app/embed/[locale]/[widget]/page.tsx: a browser asking for anything but a frame gets a 404.
    if (hit.fetchDest && hit.fetchDest !== "iframe") {
      return done(404, { "Content-Type": "text/plain" }, "not found");
    }
    const widget = m[2] as string;
    const id = /^w\d{1,6}$/.test(url.searchParams.get("id") ?? "")
      ? url.searchParams.get("id")
      : null;
    const headers: Record<string, string> = {
      ...security.responseHeaders("staging", url.pathname),
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    };

    // The parent: the Referer's origin; for the form's own post, the one this frame id was opened for.
    const sent = hit.method === "POST";
    let parent = originOf(hit.referer);
    if (sent && id && parentOf.has(id)) parent = parentOf.get(id) ?? null;
    const key = url.searchParams.get("key") ?? "";
    const allowed = KEY_SHAPE.test(key) && key === KEY && !!parent && allowedSites.has(parent);
    if (allowed && parent) {
      // lib/embed.ts withEmbedHeaders: `frame-ancestors 'none'` opened to the one origin.
      const parts = (headers["Content-Security-Policy"] ?? "").split("; ");
      const at = parts.indexOf("frame-ancestors 'none'");
      if (at >= 0) parts[at] = `frame-ancestors ${parent}`;
      headers["Content-Security-Policy"] = parts.join("; ");
      delete headers["X-Frame-Options"];
      if (id && !sent) parentOf.set(id, parent);
    }
    if (sent) hit.body = await readBody(req);
    const html = frameDocument(widget, id, `${url.pathname}${url.search}`, sent).replace(
      "@PARENT@",
      esc(parent ?? ""),
    );
    return done(200, headers, html);
  });

  const hostServer = (which: "allowed" | "other"): Server =>
    createServer((req, res) => {
      const body = hostPages[which].get(new URL(req.url ?? "/", "http://host.invalid").pathname);
      if (!body) return send(res, 404, { "Content-Type": "text/plain" }, "not found");
      send(res, 200, { "Content-Type": "text/html; charset=utf-8" }, body);
    });
  const allowedHost = hostServer("allowed");
  const otherHost = hostServer("other");

  const listen = (s: Server, host: string) =>
    new Promise<string>((resolve, reject) => {
      s.once("error", reject);
      s.listen(0, host, () => resolve(`http://${host}:${(s.address() as AddressInfo).port}`));
    });
  const frameOrigin = await listen(frameSite, "127.0.0.1");
  const allowedOrigin = await listen(allowedHost, "localhost");
  const otherOrigin = await listen(otherHost, "localhost");
  allowedSites.add(allowedOrigin);

  const site: WidgetSite = {
    frameOrigin,
    allowedOrigin,
    otherOrigin,
    versions,
    hits,
    page: (html, on = "allowed") => {
      const path = `/p${++pageCounter}`;
      hostPages[on].set(path, html);
      return `${on === "allowed" ? allowedOrigin : otherOrigin}${path}`;
    },
    hostPage: (o = {}) => {
      const widget = o.widget ?? "register";
      const loader = o.loader ?? "v1";
      const key = o.key === undefined ? KEY : o.key;
      const pinned = loader !== "v1";
      const integrity = pinned ? versions.versions[loader.replace(/^v/, "")] : undefined;
      if (pinned && !integrity) throw new Error(`versions.json has no integrity for ${loader}`);
      const attrs = Object.entries(o.attrs ?? {})
        .map(([k, v]) => ` ${k}="${esc(v)}"`)
        .join("");
      return `<!doctype html>
<html lang="${esc(o.htmlLang ?? "en")}"><head><meta charset="utf-8" /><title>Elite Sports (our own website)</title></head>
<body><h1>Elite Sports Academy</h1>
<academorix-${widget}${attrs}><a href="https://elitesports.example/${widget}">${esc(o.link ?? "Ask us a question")}</a></academorix-${widget}>
${o.extra ?? ""}
<script async src="${frameOrigin}/embed/${loader}/loader.js"${key ? ` data-key="${key}"` : ""}${integrity ? ` integrity="${integrity}" crossorigin="anonymous"` : ""}></script>
</body></html>`;
    },
  };

  const close = () =>
    Promise.all(
      [frameSite, allowedHost, otherHost].map(
        (s) => new Promise<void>((resolve) => s.close(() => resolve())),
      ),
    ).then(() => undefined);
  return { site, close };
}

/** `test` with a per-worker stand-in site and an empty request log at the start of every test. */
export const test = base.extend<{ reset: void }, { site: WidgetSite }>({
  site: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const { site, close } = await startWidgetSite();
      await use(site);
      await close();
    },
    { scope: "worker" },
  ],
  reset: [
    async ({ site }, use) => {
      site.hits.length = 0;
      await use();
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
