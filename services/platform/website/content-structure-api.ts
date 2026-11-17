// Academorix file contract:
// Purpose: content structure api, part of this unit.
// Boundary: what content-structure-api declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { withGlobal } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { idempotent } from "../../lib/idempotency";
import {
  operatorToRead,
  operatorToWrite,
  reasonOf,
} from "./src/modules/site_control/services/operator-authority.service";
import { idempotencyStore } from "./cache";
import {
  addContentChange,
  contentTrail,
} from "./src/modules/content/services/content-authority.service";
import { contentError, contentGuard } from "./src/modules/content/errors/content.error";
import { loadGroups, loadTargets } from "./src/modules/content/services/content-load.service";
import {
  actionOf,
  draftId,
  LOCALES,
  type ContentDoc,
} from "./src/modules/content/functions/content-rule.function";
import { contentStore } from "./src/modules/content/services/content-source.service";
import type { ContentStore } from "./src/modules/content/services/content-store.service";
import {
  applyEdits,
  checkStructure,
  diffStructure,
  navDocId,
  structureOf,
  type NavDoc,
  type NavDocs,
} from "./src/modules/content/functions/content-structure.function";
import type {
  ContentLocale,
  StructureEdit,
  StructureLinkCheck,
  WebsiteStructure,
  WebsiteStructurePublished,
  WebsiteStructureSaved,
} from "./content-wire";
import { getOrm } from "./orm";

/*
 * Structure (Ops > Website > Structure): the site map as the navigation documents hold it (menu groups,
 * the pages in them, each page's product bar topics and header button, previous / next by order).
 *
 *   Reads      every operator.
 *   Save       capability `website`: edits go to a DRAFT of the navigation documents (the live site does not
 *              change). Link problems are returned; they do not stop a draft being saved.
 *   Publish    capability + fresh second factor: refused while any link reaches nothing (every link target
 *              must be a published page, a redirect or an app route). A page with no product bar only warns.
 *   Discard    drops the draft.
 * The audit row (subject `structure`) keeps the operations used and the languages touched, never a word.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const MAX_EDITS = 100;

interface NavState {
  published: NavDocs;
  draft: NavDocs;
  /** The draft where there is one, else the published document. */
  effective: NavDocs;
  hasDraft: boolean;
}

export async function loadNav(store: ContentStore): Promise<NavState> {
  const ids = LOCALES.flatMap((l) => [navDocId(l), draftId(navDocId(l))]);
  const docs = await store.full(ids);
  const get = (id: string) => (docs.find((d) => d._id === id) as NavDoc | undefined) ?? null;
  const published = {} as NavDocs;
  const draft = {} as NavDocs;
  const effective = {} as NavDocs;
  for (const l of LOCALES) {
    published[l] = get(navDocId(l));
    draft[l] = get(draftId(navDocId(l)));
    effective[l] = draft[l] ?? published[l];
  }
  return { published, draft, effective, hasDraft: LOCALES.some((l) => !!draft[l]) };
}

export async function structureView(
  store: ContentStore,
  canEdit: boolean,
  state?: NavState,
): Promise<WebsiteStructure> {
  const nav = state ?? (await loadNav(store));
  const targets = await loadTargets(await loadGroups(store));
  const now = new Date();
  let publishedAt: string | null = null;
  let publishedBy: WebsiteStructure["publishedBy"] = null;
  try {
    const txs = await store.transactions(
      LOCALES.map((l) => navDocId(l)),
      50,
    );
    for (const tx of txs)
      if (LOCALES.some((l) => actionOf(tx, navDocId(l)).action === "published")) {
        publishedAt = tx.at;
        if (tx.author) {
          const names = await store.userNames([tx.author]);
          publishedBy = { id: tx.author, name: names[tx.author] ?? null };
        }
        break;
      }
  } catch {
    // when and by whom is a nicety
  }
  return {
    locale: "en",
    groups: structureOf(nav.effective, targets),
    hasDraft: nav.hasDraft,
    changes: nav.hasDraft ? diffStructure(nav.published, nav.effective) : [],
    check: checkStructure(nav.effective, targets, now),
    publishedAt,
    publishedBy,
    canEdit,
    source: store.mode,
  };
}

export const websiteStructure = api(
  { expose: true, auth: true, method: "GET", path: "/website/operator/structure" },
  async (): Promise<WebsiteStructure> =>
    contentGuard(async () => {
      const o = await operatorToRead();
      return structureView(contentStore(), o.canEdit);
    }),
);

export const websiteStructureCheck = api(
  { expose: true, auth: true, method: "GET", path: "/website/operator/structure/check" },
  async (): Promise<StructureLinkCheck> =>
    contentGuard(async () => {
      await operatorToRead();
      const store = contentStore();
      const nav = await loadNav(store);
      return checkStructure(nav.effective, await loadTargets(await loadGroups(store)), new Date());
    }),
);

const OPS = new Set(["set_topics", "set_header_cta", "move", "start_bar", "copy_bar"]);

export const saveWebsiteStructure = api(
  { expose: true, auth: true, method: "PUT", path: "/website/operator/structure" },
  async (req: Idem & { edits: StructureEdit[] }): Promise<WebsiteStructureSaved> =>
    contentGuard(async () => {
      const o = await operatorToWrite();
      if (!Array.isArray(req.edits) || req.edits.length === 0 || req.edits.length > MAX_EDITS)
        throw contentError.invalid(`edits must be a list of 1 to ${MAX_EDITS}`);
      for (const e of req.edits)
        if (!OPS.has(e.op) || typeof e.href !== "string" || !e.href.startsWith("/"))
          throw contentError.invalid("each edit needs a known op and the page address in href");
      const store = contentStore();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `saveWebsiteStructure:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const nav = await loadNav(store);
          if (!nav.effective.en)
            throw contentError.state("the site has no navigation document yet");
          const r = applyEdits(nav.effective, req.edits);
          if (r.errors.length > 0)
            throw contentError.invalid(
              `some edits cannot be applied: ${r.errors.map((e) => `#${e.edit + 1} ${e.code}`).join(", ")}`,
            );
          if (r.touched.length === 0) return { structure: await structureView(store, true, nav) };
          await store.commit(
            r.touched.map((l) => ({
              createOrReplace: { ...(r.docs[l] as ContentDoc), _id: draftId(navDocId(l)) },
            })),
          );
          const ops = [...new Set(req.edits.map((e) => e.op))];
          await withGlobal(await getOrm(), async (em) => {
            addContentChange(em, o.userId, {
              subject: "structure",
              key: "navigation",
              action: "save_draft",
              from: null,
              to: "draft",
              fields: [...ops, ...r.touched],
            });
            await em.flush();
          });
          await contentTrail(o, {
            subject: "structure",
            key: "navigation",
            action: "save_draft",
            fields: [...ops, ...r.touched],
          });
          return { structure: await structureView(store, true) };
        },
      );
    }),
);

export const publishWebsiteStructure = api(
  { expose: true, auth: true, method: "POST", path: "/website/operator/structure/publish" },
  async (req: Idem & { reason?: string }): Promise<WebsiteStructurePublished> =>
    contentGuard(async () => {
      const o = await operatorToWrite({ stepUp: true });
      const reason = req.reason === undefined || req.reason === "" ? null : reasonOf(req.reason);
      const store = contentStore();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `publishWebsiteStructure:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const nav = await loadNav(store);
          const locales = LOCALES.filter((l) => !!nav.draft[l]);
          if (locales.length === 0)
            throw contentError.state("there are no structure changes waiting");
          const check = checkStructure(
            nav.effective,
            await loadTargets(await loadGroups(store)),
            new Date(),
          );
          const blocking = check.problems.filter((p) => p.blocking);
          if (blocking.length > 0)
            throw contentError.blocked(
              `cannot publish: ${blocking
                .slice(0, 8)
                .map((p) => `${p.where} -> ${p.href}`)
                .join(", ")}`,
            );
          const changes = diffStructure(nav.published, nav.effective);
          await store.commit(
            locales.flatMap((l) => [
              { createOrReplace: { ...(nav.draft[l] as ContentDoc), _id: navDocId(l) } },
              { delete: { id: draftId(navDocId(l)) } },
            ]),
          );
          await withGlobal(await getOrm(), async (em) => {
            addContentChange(em, o.userId, {
              subject: "structure",
              key: "navigation",
              action: "publish",
              from: "draft",
              to: "published",
              fields: locales,
              version: check.links,
              reason,
            });
            await em.flush();
          });
          await contentTrail(o, {
            subject: "structure",
            key: "navigation",
            action: "publish",
            from: "draft",
            to: "published",
            fields: locales,
            version: check.links,
          });
          return {
            published: locales as ContentLocale[],
            linksChecked: check.links,
            changes,
            structure: await structureView(store, true),
          };
        },
      );
    }),
);

export const discardWebsiteStructure = api(
  { expose: true, auth: true, method: "POST", path: "/website/operator/structure/discard" },
  async (req: Idem): Promise<WebsiteStructureSaved> =>
    contentGuard(async () => {
      const o = await operatorToWrite();
      const store = contentStore();
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: o.userId,
          op: `discardWebsiteStructure:${o.userId}`,
          key: req.idempotencyKey,
        },
        async () => {
          const nav = await loadNav(store);
          const locales = LOCALES.filter((l) => !!nav.draft[l]);
          if (locales.length === 0)
            throw contentError.state("there are no structure changes waiting");
          await store.commit(locales.map((l) => ({ delete: { id: draftId(navDocId(l)) } })));
          await withGlobal(await getOrm(), async (em) => {
            addContentChange(em, o.userId, {
              subject: "structure",
              key: "navigation",
              action: "discard_draft",
              from: "draft",
              to: null,
              fields: locales,
            });
            await em.flush();
          });
          await contentTrail(o, {
            subject: "structure",
            key: "navigation",
            action: "discard_draft",
            fields: locales,
          });
          return { structure: await structureView(store, true) };
        },
      );
    }),
);
