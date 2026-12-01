import { expect, test } from "@playwright/test";

/*
 * Link check: crawls the landing from `/` and `/ar` — every page reachable through the header,
 * mega-menus, mobile menu, footer, CTAs and in-page links — and fails on
 *
 *   - an internal link that answers 4xx/5xx (redirects are followed; a redirect off-site, like
 *     /resources/status → status.academorix.com, counts as fine);
 *   - an in-page or cross-page anchor (`/ai#waitlist`) whose target id isn't on the page;
 *   - a malformed external URL (external sites are not fetched: tests stay offline).
 *
 * Runs against the e2e landing server (SANITY_DISABLED=1, the local snapshot). To check a dev
 * server instead: LINKS_BASE_URL=http://localhost:3100 pnpm academorix e2e landing links.test.ts
 */

const START = ["/", "/ar"];
const MAX_PAGES = 600;
const HREF = /<a\b[^>]*?\bhref="([^"]+)"/g;

function decode(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"');
}

test("every internal link and anchor resolves, in English and Arabic", async ({
  request,
  baseURL,
}) => {
  test.setTimeout(600_000);
  const base = process.env.LINKS_BASE_URL ?? baseURL!;
  const html = new Map<string, string>(); // path → body
  const status = new Map<string, number>();
  const refs = new Map<string, Set<string>>(); // link → pages that use it
  const queue = [...START];
  const problems: string[] = [];

  const note = (link: string, from: string) => {
    if (!refs.has(link)) refs.set(link, new Set());
    refs.get(link)!.add(from);
  };

  while (queue.length && html.size < MAX_PAGES) {
    const path = queue.shift()!;
    if (status.has(path)) continue;
    const res = await request.get(new URL(path, base).toString(), { maxRedirects: 0 });
    let code = res.status();
    let finalPath = path;
    if (code >= 300 && code < 400) {
      const to = res.headers().location ?? "";
      const target = new URL(to, base);
      if (target.origin !== new URL(base).origin) {
        status.set(path, 200); // leaves the site: fine
        continue;
      }
      finalPath = target.pathname + target.search;
      const followed = await request.get(target.toString());
      code = followed.status();
      status.set(path, code);
      if (code < 400) html.set(finalPath, await followed.text());
    } else {
      status.set(path, code);
      if (code < 400 && (res.headers()["content-type"] ?? "").includes("text/html"))
        html.set(path, await res.text());
    }
    const body = html.get(finalPath);
    if (!body) continue;
    for (const m of body.matchAll(HREF)) {
      const href = decode(m[1]!);
      if (/^(mailto:|tel:|javascript:)/.test(href)) continue;
      if (/^https?:\/\//.test(href)) {
        try {
          const u = new URL(href);
          if (u.origin === new URL(base).origin) {
            queue.push(u.pathname);
          } else if (!href.startsWith("https://") && !href.startsWith("http://localhost")) {
            problems.push(`insecure external link ${href} on ${finalPath}`);
          }
        } catch {
          problems.push(`malformed external link ${href} on ${finalPath}`);
        }
        continue;
      }
      const u = new URL(href, new URL(finalPath, base));
      if (u.pathname.startsWith("/_next/") || u.pathname.startsWith("/api/")) continue;
      const link = u.pathname + (u.hash || "");
      note(link, finalPath);
      if (!status.has(u.pathname)) queue.push(u.pathname);
    }
  }

  for (const [link, from] of refs) {
    const [path, hash] = link.split("#") as [string, string | undefined];
    const code = status.get(path);
    const where = [...from].slice(0, 3).join(", ");
    if (code === undefined) continue; // over MAX_PAGES
    if (code >= 400) {
      problems.push(`${code} ${path} (linked from ${where})`);
      continue;
    }
    if (hash) {
      const body = html.get(path);
      const id = decodeURIComponent(hash);
      if (body && !body.includes(`id="${id}"`))
        problems.push(`missing anchor #${id} on ${path} (linked from ${where})`);
    }
  }

  expect(html.size, "crawled pages").toBeGreaterThan(20);
  expect(problems, problems.join("\n")).toEqual([]);
});
