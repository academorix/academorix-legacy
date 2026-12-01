import { resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import type { PublicNewsList, PublicNewsPostWire } from "@academorix/domain";
import { headers } from "next/headers";
import { cache } from "react";

import { requestAccess, requestHost } from "@/src/functions/site.function";
import { apiRequestHeaders } from "@/src/functions/site-image.function";

/*
 * The academy's news (`GET /sites/news`, `GET /sites/news/post`; marketing site-news.ts): only
 * live posts, already whitelisted by the API (no person's data, pictures by the site picture
 * rule, the author only with their own yes). The host is the only academy input, the visitor's
 * edge address rides along for the API's per-IP limit, as for `/sites/data`. Never cached here
 * (`no-store`): a post taken off is gone on the next render. A miss or an outage is `null`; the
 * caller shows the "not available" line or a 404, never a 500. Nothing is logged.
 */

function apiBase(): string | null {
  const mode = resolveApiMode(
    process.env.ACADEMORIX_API_URL,
    undefined,
    resolveAppEnv(process.env.ACADEMORIX_APP_ENV),
  );
  return mode.mode === "http" ? mode.baseURL : null;
}

async function get<T>(path: string, q: Record<string, string>): Promise<T | null | "missing"> {
  const base = apiBase();
  const host = await requestHost();
  if (!base || !host) return null;
  const ip = (await headers()).get("cf-connecting-ip")?.trim();
  // A password-mode site's visitor: their access value, checked by the API (src/functions/site-access.function.ts).
  const access = await requestAccess();
  try {
    const res = await fetch(`${base}${path}?${new URLSearchParams({ host, ...q })}`, {
      // The visitor's address with the Worker's proof (the API trusts the address only with it; without
      // it every visitor of every academy would share one rate bucket), as src/functions/site.function.ts does.
      headers: {
        ...apiRequestHeaders(ip, process.env.EDGE_WORKER_SHARED_SECRET),
        ...(access ? { "X-Site-Access": access } : {}),
      },
      cache: "no-store",
      // A redirect must never carry the proof header to another host.
      redirect: "manual",
    });
    if (res.status === 404) return "missing";
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** The live posts (newest first) with the topic counts; null when the API can't answer. */
export const getNewsList = cache(async (topic: string | null, limit: number, offset = 0) => {
  const r = await get<PublicNewsList>("/sites/news", {
    ...(topic ? { topic } : {}),
    limit: String(limit),
    offset: String(offset),
  });
  return r === "missing" ? null : r;
});

/** One live post and three to keep reading; "missing" for no such live post, null on an outage. */
export const getNewsPost = cache(async (slug: string) =>
  get<PublicNewsPostWire>("/sites/news/post", { slug }),
);
