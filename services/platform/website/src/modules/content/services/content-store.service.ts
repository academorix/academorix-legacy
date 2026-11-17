// Academorix file contract:
// Purpose: Defines the content store interface and the in-memory fake store used in tests and previews.
// Boundary: what content-store.service declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { fixtureDocs } from "../functions/content-fixture.function";
import {
  baseId,
  isDraftId,
  slugOf,
  topField,
  type ContentDoc,
  type ContentTx,
  type ContentTxMutation,
  type DocLite,
} from "../functions/content-rule.function";

/*
 * The content engine behind Ops (Sanity). One small interface the endpoints use; two implementations:
 *   - `content-sanity.ts`: the real thing, over Sanity's HTTP API, with the Encore secret
 *     `SanityOpsToken` (value set by the owner, read only through `readAppSecret`);
 *   - `FakeContentStore` here: an in-memory dataset seeded from `content-fixture.ts`, used in tests, in local
 *     work and in preview environments (the provider-mode convention, `services/lib/provider-mode.ts`).
 */

export type ContentMutation = { createOrReplace: ContentDoc } | { delete: { id: string } };

/** The content engine did not answer (or is not set up). Mapped to `unavailable` at the endpoint. */
export class ContentUnavailable extends Error {
  constructor(
    message: string,
    readonly reason: "unreachable" | "not_configured" | "refused",
  ) {
    super(message);
    this.name = "ContentUnavailable";
  }
}

export interface ContentStore {
  readonly mode: "sanity" | "fake";
  /** Light projection of every document of these types, published and draft. */
  lite(types: readonly string[]): Promise<DocLite[]>;
  /** Full documents by id (a missing id is left out). */
  full(ids: readonly string[]): Promise<ContentDoc[]>;
  /** Applies the mutations in one transaction. */
  commit(mutations: readonly ContentMutation[]): Promise<{ transactionId: string }>;
  /** Newest first. */
  transactions(ids: readonly string[], limit: number): Promise<ContentTx[]>;
  /** The document as it stood after a transaction. */
  revision(id: string, transactionId: string): Promise<ContentDoc | null>;
  /** Display names for content-engine user ids (an id with no name is left out). */
  userNames(ids: readonly string[]): Promise<Record<string, string>>;
  /** The id of the user the credentials act as (the Ops token), so its own writes are not repeated in the feed. */
  self(): Promise<string | null>;
  /** Throws `ContentUnavailable` when the engine does not answer. */
  ping(): Promise<void>;
}

const liteOf = (d: ContentDoc): DocLite => ({
  _id: d._id,
  _type: d._type,
  _updatedAt: d._updatedAt ?? new Date(0).toISOString(),
  language: d.language ?? "en",
  slug: slugOf(d),
  path: typeof d.path === "string" ? d.path : null,
  title: d.title ?? "",
  sections: (d.sections ?? []).map((s) => ({
    _key: s._key,
    _type: s._type,
    ...(typeof s.title === "string" ? { title: s.title } : {}),
  })),
});

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const FAKE_OPS_USER = "fake-ops-token";

interface FakeTx {
  tx: ContentTx;
  /** The state of each touched document after the transaction (null = deleted). */
  after: Map<string, ContentDoc | null>;
}

export class FakeContentStore implements ContentStore {
  readonly mode = "fake" as const;
  private docs = new Map<string, ContentDoc>();
  private log: FakeTx[] = [];
  private seq = 0;
  private clock = 0;
  /** `ping` and every call throw while this is set (tests of the "engine down" states). */
  down = false;
  readonly names: Record<string, string> = {
    "fake-editor-1": "Lina Haddad",
    "fake-editor-2": "Omar Saleh",
    [FAKE_OPS_USER]: "Ops",
  };

  constructor(seed: readonly ContentDoc[] = fixtureDocs()) {
    for (const d of seed) this.docs.set(d._id, clone(d));
  }

  private check() {
    if (this.down) throw new ContentUnavailable("the content engine did not answer", "unreachable");
  }

  async lite(types: readonly string[]): Promise<DocLite[]> {
    this.check();
    return [...this.docs.values()].filter((d) => types.includes(d._type)).map(liteOf);
  }

  async full(ids: readonly string[]): Promise<ContentDoc[]> {
    this.check();
    return ids
      .map((i) => this.docs.get(i))
      .filter((d): d is ContentDoc => !!d)
      .map(clone);
  }

  /** `author` lets a test play a Studio editor (the default is the Ops token). */
  async commit(
    mutations: readonly ContentMutation[],
    author: string = FAKE_OPS_USER,
  ): Promise<{ transactionId: string }> {
    this.check();
    const id = `tx-${String(++this.seq).padStart(5, "0")}`;
    const at = new Date(
      Date.parse("2026-11-15T12:00:00.000Z") + ++this.clock * 60_000,
    ).toISOString();
    const after = new Map<string, ContentDoc | null>();
    const summary: ContentTxMutation[] = [];
    for (const m of mutations) {
      if ("createOrReplace" in m) {
        const d = clone(m.createOrReplace);
        d._rev = id;
        d._updatedAt = at;
        d._createdAt ??= at;
        this.docs.set(d._id, d);
        after.set(d._id, clone(d));
        summary.push({ kind: "createOrReplace", id: d._id, fields: ["document"] });
      } else {
        this.docs.delete(m.delete.id);
        after.set(m.delete.id, null);
        summary.push({ kind: "delete", id: m.delete.id, fields: [] });
      }
    }
    this.log.push({ tx: { id, at, author, mutations: summary }, after });
    return { transactionId: id };
  }

  /** A Studio edit: patches `fields` of the draft of `id` as `author` (creates the draft from the live copy). */
  async studioEdit(
    id: string,
    patch: Record<string, unknown>,
    author = "fake-editor-1",
  ): Promise<void> {
    const draft = this.docs.get(`drafts.${baseId(id)}`) ?? this.docs.get(baseId(id));
    if (!draft) throw new Error(`no document ${id}`);
    const next = { ...clone(draft), ...patch, _id: `drafts.${baseId(id)}` } as ContentDoc;
    await this.commit([{ createOrReplace: next }], author);
    const last = this.log[this.log.length - 1]!;
    last.tx.mutations = [
      { kind: "patch", id: next._id, fields: Object.keys(patch).map(topField).sort() },
    ];
  }

  async transactions(ids: readonly string[], limit: number): Promise<ContentTx[]> {
    this.check();
    const want = new Set(ids.map(baseId));
    return this.log
      .filter((l) => l.tx.mutations.some((m) => want.has(baseId(m.id))))
      .map((l) => clone(l.tx))
      .reverse()
      .slice(0, limit);
  }

  async revision(id: string, transactionId: string): Promise<ContentDoc | null> {
    this.check();
    const entry = this.log.find((l) => l.tx.id === transactionId);
    const d = entry?.after.get(id);
    return d ? clone(d) : null;
  }

  async userNames(ids: readonly string[]): Promise<Record<string, string>> {
    return Object.fromEntries(ids.filter((i) => this.names[i]).map((i) => [i, this.names[i]!]));
  }

  async self(): Promise<string | null> {
    return FAKE_OPS_USER;
  }

  async ping(): Promise<void> {
    this.check();
  }

  /** Test helpers. */
  has(id: string): boolean {
    return this.docs.has(id);
  }
  get(id: string): ContentDoc | undefined {
    const d = this.docs.get(id);
    return d ? clone(d) : undefined;
  }
  drafts(): string[] {
    return [...this.docs.keys()].filter(isDraftId);
  }
}

// --- the fake dataset of this process --------------------------------------------------------------

let fake: FakeContentStore | null = null;

/** The one fake dataset of this process (lazy), for tests that seed or inspect it. */
export function fakeContent(): FakeContentStore {
  return (fake ??= new FakeContentStore());
}

/** Starts the fake from the fixture again (tests). */
export function resetFakeContent(): FakeContentStore {
  fake = new FakeContentStore();
  return fake;
}
