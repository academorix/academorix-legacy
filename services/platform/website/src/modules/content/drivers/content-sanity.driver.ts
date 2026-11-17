// Academorix file contract:
// Purpose: Reads and writes the Sanity dataset over HTTP with the Ops token read through readAppSecret.
// Boundary: what content-sanity.driver declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../../../../../lib/secrets";
import {
  topField,
  type ContentDoc,
  type ContentTx,
  type ContentTxMutation,
  type DocLite,
} from "../functions/content-rule.function";
import {
  ContentUnavailable,
  type ContentMutation,
  type ContentStore,
} from "../services/content-store.service";

/*
 * The content engine over Sanity's HTTP API. Not secret: the project id and dataset (also in
 * `apps/web/lib/sanity/env.ts` and `apps/studio/env.ts`: keep the three in step). The API token is the
 * Encore secret `SanityOpsToken` — an Editor-role token, created by the OWNER in sanity.io/manage and set
 * as a deployment secret; no value is ever written here. Read only through `readAppSecret`.
 *
 * Never called from tests or local work: the provider-mode convention selects the fake there
 * (`content-source.ts`). The request shapes are tested with an injected `fetch` (`content-sanity.test.ts`).
 */

export const SANITY_PROJECT_ID = "8h1qe8ww";
export const SANITY_DATASET = "production";
export const SANITY_API_VERSION = "2025-09-01";
/** Where editors open a document (the hosted Studio, `apps/studio/sanity.cli.ts`). */
export const STUDIO_URL = "https://academorix.sanity.studio";

/** Value set by the owner (an Editor token for the dataset). Unset = the bridge answers `not_configured`. */
const sanityOpsToken = secret("SanityOpsToken");

export const tokenFromSecret = (): string | undefined => readAppSecret(sanityOpsToken);

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface SanityConfig {
  projectId: string;
  dataset: string;
  apiVersion: string;
  token: () => string | undefined;
  fetch: FetchLike;
  timeoutMs: number;
}

export const defaultConfig = (): SanityConfig => ({
  projectId: SANITY_PROJECT_ID,
  dataset: SANITY_DATASET,
  apiVersion: SANITY_API_VERSION,
  token: tokenFromSecret,
  fetch: (url, init) => fetch(url, init),
  timeoutMs: 8_000,
});

const SYSTEM = ["_rev", "_updatedAt", "_createdAt"] as const;
const writable = (d: ContentDoc): ContentDoc => {
  const o = { ...d };
  for (const k of SYSTEM) delete o[k];
  return o;
};

interface RawTx {
  id: string;
  timestamp: string;
  author?: string;
  mutations?: Record<string, unknown>[];
}

function summarise(m: Record<string, unknown>): ContentTxMutation | null {
  for (const kind of ["create", "createOrReplace", "createIfNotExists"] as const) {
    const d = m[kind] as { _id?: string } | undefined;
    if (d && typeof d._id === "string") return { kind, id: d._id, fields: ["document"] };
  }
  const del = m.delete as { id?: string } | undefined;
  if (del && typeof del.id === "string") return { kind: "delete", id: del.id, fields: [] };
  const patch = m.patch as
    | {
        id?: string;
        set?: Record<string, unknown>;
        unset?: string[];
        setIfMissing?: Record<string, unknown>;
        insert?: unknown;
      }
    | undefined;
  if (patch && typeof patch.id === "string") {
    const names = [
      ...Object.keys(patch.set ?? {}),
      ...Object.keys(patch.setIfMissing ?? {}),
      ...(patch.unset ?? []),
      ...(patch.insert ? ["sections"] : []),
    ].map(topField);
    return { kind: "patch", id: patch.id, fields: [...new Set(names)].sort() };
  }
  return null;
}

export class SanityContentStore implements ContentStore {
  readonly mode = "sanity" as const;
  private users = new Map<string, { name: string | null; at: number }>();
  private me: { id: string | null; at: number } | null = null;

  constructor(private readonly cfg: SanityConfig = defaultConfig()) {}

  private get base() {
    return `https://${this.cfg.projectId}.api.sanity.io/v${this.cfg.apiVersion}`;
  }

  private async call(method: "GET" | "POST", url: string, body?: unknown): Promise<string> {
    const token = this.cfg.token();
    if (!token)
      throw new ContentUnavailable("the content engine token is not set", "not_configured");
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.cfg.timeoutMs);
    try {
      const res = await this.cfg.fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: ctl.signal,
      });
      const text = await res.text();
      if (res.status === 401 || res.status === 403)
        throw new ContentUnavailable("the content engine refused the token", "refused");
      if (!res.ok)
        throw new ContentUnavailable(`the content engine answered ${res.status}`, "unreachable");
      return text;
    } catch (e) {
      if (e instanceof ContentUnavailable) throw e;
      throw new ContentUnavailable("the content engine did not answer", "unreachable");
    } finally {
      clearTimeout(timer);
    }
  }

  private async query<T>(query: string, params: Record<string, unknown>): Promise<T> {
    const text = await this.call(
      "POST",
      `${this.base}/data/query/${this.cfg.dataset}?perspective=raw`,
      { query, params },
    );
    return (JSON.parse(text) as { result: T }).result;
  }

  async lite(types: readonly string[]): Promise<DocLite[]> {
    const rows = await this.query<
      {
        _id: string;
        _type: string;
        _updatedAt: string;
        language: string;
        slug: string | null;
        path: string | null;
        title: string | null;
        sections: { _key: string; _type: string; title?: unknown }[] | null;
      }[]
    >(
      `*[_type in $types]{_id,_type,_updatedAt,"language":coalesce(language,"en"),"slug":slug.current,path,title,"sections":sections[]{_key,_type,title}}`,
      { types: [...types] },
    );
    return rows.map((r) => ({
      _id: r._id,
      _type: r._type,
      _updatedAt: r._updatedAt,
      language: r.language,
      slug: r.slug ?? "",
      path: r.path ?? null,
      title: r.title ?? "",
      sections: (r.sections ?? []).map((s) => ({
        _key: s._key,
        _type: s._type,
        ...(typeof s.title === "string" ? { title: s.title } : {}),
      })),
    }));
  }

  async full(ids: readonly string[]): Promise<ContentDoc[]> {
    if (ids.length === 0) return [];
    return this.query<ContentDoc[]>(`*[_id in $ids]`, { ids: [...ids] });
  }

  async commit(mutations: readonly ContentMutation[]): Promise<{ transactionId: string }> {
    const body = {
      mutations: mutations.map((m) =>
        "createOrReplace" in m
          ? { createOrReplace: writable(m.createOrReplace) }
          : { delete: m.delete },
      ),
    };
    const text = await this.call(
      "POST",
      `${this.base}/data/mutate/${this.cfg.dataset}?returnIds=true&visibility=sync`,
      body,
    );
    return { transactionId: (JSON.parse(text) as { transactionId: string }).transactionId };
  }

  async transactions(ids: readonly string[], limit: number): Promise<ContentTx[]> {
    if (ids.length === 0) return [];
    const text = await this.call(
      "GET",
      `${this.base}/data/history/${this.cfg.dataset}/transactions/${ids.map(encodeURIComponent).join(",")}?limit=${limit}&reverse=true`,
    );
    return text
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as RawTx)
      .map((t) => ({
        id: t.id,
        at: t.timestamp,
        author: t.author ?? null,
        mutations: (t.mutations ?? []).map(summarise).filter((m): m is ContentTxMutation => !!m),
      }));
  }

  async revision(id: string, transactionId: string): Promise<ContentDoc | null> {
    const text = await this.call(
      "GET",
      `${this.base}/data/history/${this.cfg.dataset}/documents/${encodeURIComponent(id)}?revision=${encodeURIComponent(transactionId)}`,
    );
    return (JSON.parse(text) as { documents?: ContentDoc[] }).documents?.[0] ?? null;
  }

  async userNames(ids: readonly string[]): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const now = Date.now();
    const missing = [...new Set(ids)].filter((i) => {
      const c = this.users.get(i);
      if (c && now - c.at < 600_000) {
        if (c.name) out[i] = c.name;
        return false;
      }
      return true;
    });
    if (missing.length === 0) return out;
    try {
      const text = await this.call(
        "GET",
        `https://api.sanity.io/v2021-06-07/projects/${this.cfg.projectId}/users/${missing.map(encodeURIComponent).join(",")}`,
      );
      const parsed = JSON.parse(text) as
        | { id: string; displayName?: string }[]
        | { id: string; displayName?: string };
      for (const u of Array.isArray(parsed) ? parsed : [parsed]) {
        this.users.set(u.id, { name: u.displayName ?? null, at: now });
        if (u.displayName) out[u.id] = u.displayName;
      }
    } catch {
      // Names are a nicety: an id with no name is shown as it is.
    }
    return out;
  }

  async self(): Promise<string | null> {
    if (this.me && Date.now() - this.me.at < 3_600_000) return this.me.id;
    try {
      const text = await this.call("GET", `${this.base}/users/me`);
      const id = (JSON.parse(text) as { id?: string }).id ?? null;
      this.me = { id, at: Date.now() };
      return id;
    } catch {
      return null;
    }
  }

  async ping(): Promise<void> {
    await this.query<unknown>(`*[_type == "navigation"][0]._id`, {});
  }
}
