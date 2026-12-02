import {
  COMMUNITY_PINS_PER_SPACE,
  communityPathsAbove,
  communityPinRefusal,
  communitySpaceQuery,
  communitySpaceVisible,
  isWithin,
  type CommunitySpaceKind,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { memberPost, spacePath } from "./api-posts.action";
import { recordAudit } from "../../community/functions/audit-publish.function";
import { idemScope, idempotencyStore } from "../../community/services/cache.service";
import { canModerate, run, type Ctx, type Em } from "../../access/services/context.service";
import { FollowRow, PostRow } from "../../../database/entities/entities";
import { announce } from "../../realtime/listeners/fanout.listener";
import { gatedCaller } from "../../access/services/gate.service";
import type { CommunityEvent } from "../../realtime/functions/hub.function";
import { postEvent } from "../../realtime/functions/signals.function";
import { postViews, type PostWire } from "../services/views.service";

/*
 * Community spaces and pins (ACA-881, CTO ruling 26 Nov). A space is a scope node the member can
 * already see — the academy, a branch or a team — never a new entity with its own membership, so a
 * space can never widen who sees a child's post: its feed and album are the feed's own read
 * (`communityFeed` / `communityAlbum` with `scopePath`), and the nodes listed here are those the
 * caller's own reach opens (`communitySpaceVisible`, the feed's audience rule). Tenant, user and
 * reach come from the session; a space path from a client is only a filter, checked again here.
 *
 * A moderator of a space pins up to `COMMUNITY_PINS_PER_SPACE` published posts on that node, until
 * a date or until unpinned. The count is taken under a per-node transaction lock, so two
 * moderators pinning at once can't make a fourth.
 */

export interface SpaceWire {
  scopePath: string;
  /** The node's name now (tenancy). */
  label: string;
  /** academy | branch | team. */
  kind: CommunitySpaceKind;
  /** The team's sport (its pictogram), for a team with one. */
  sportKey: string | null;
  /** The nearest node above it that the caller may also open; null at the top of their list. */
  parentPath: string | null;
  /** The caller follows it (its posts, stories and live sessions notify them). */
  following: boolean;
  /** The caller may post here now (the release gate, their role and the academy's settings). */
  canPost: boolean;
}

export interface SpaceDetailWire {
  space: SpaceWire;
  /** The nodes above it, the academy first (each one the caller may open). */
  ancestors: SpaceWire[];
  /** The nodes directly under it that the caller may open, by name. */
  children: SpaceWire[];
  /** The caller moderates this space: they may pin and unpin its posts. */
  canModerate: boolean;
  /** At most this many posts are pinned on one space. */
  pinLimit: number;
  /** Pins in force here now — for a moderator only (null for everyone else). */
  pinnedCount: number | null;
}

interface Node {
  path: string;
  name: string;
  type: string;
  root: boolean;
  sportKey: string | null;
}

/** A member's id as the entities type it (parsed, so a malformed id fails here). */
const userRef = (id: string) => toPublicId("user", fromPublicId("user", id));

const kindOf = (n: Node): CommunitySpaceKind =>
  n.root ? "academy" : n.type === "team" ? "team" : "branch";

/** Whether the caller may post to `path` now (staff: at or under a post grant; families: their team). */
function canPostIn(c: Ctx, path: string): boolean {
  return c.postPaths.some((p) => (c.actor.kind === "staff" ? isWithin(path, p) : p === path));
}

/** The caller's follows, as a set of paths. */
async function followed(em: Em, c: Ctx): Promise<Set<string>> {
  const rows = await em.find(FollowRow, { userId: userRef(c.a.userID) });
  return new Set(rows.map((r) => r.scopePath));
}

/** Nodes as spaces, each with its nearest listed parent; only those the caller may open. */
function spacesOf(c: Ctx, nodes: readonly Node[], follows: ReadonlySet<string>): SpaceWire[] {
  const open = nodes.filter((n) => communitySpaceVisible(c.viewer, n.path));
  const paths = new Set(open.map((n) => n.path));
  return open
    .map((n) => {
      const parts = n.path.split(".");
      let parentPath: string | null = null;
      for (let i = parts.length - 1; i > 0 && parentPath === null; i--) {
        const up = parts.slice(0, i).join(".");
        if (paths.has(up)) parentPath = up;
      }
      return {
        scopePath: n.path,
        label: n.name,
        kind: kindOf(n),
        sportKey: n.type === "team" ? n.sportKey : null,
        parentPath,
        following: follows.has(n.path),
        canPost: canPostIn(c, n.path),
      };
    })
    .sort((x, y) => x.scopePath.localeCompare(y.scopePath));
}

/**
 * The spaces the caller may open, in tree order: staff the nodes at and under their staff grants
 * and the nodes above them; a family its own athletes' nodes and the nodes above.
 */
export const communitySpaces = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/spaces" },
  async (): Promise<{ spaces: SpaceWire[] }> =>
    guard(async () => {
      const a = await gatedCaller();
      return run(a, async (em, c) => {
        const q = communitySpaceQuery(c.viewer);
        if (q.at.length === 0 && q.under.length === 0) return { spaces: [] };
        const [{ nodes }, follows] = await Promise.all([
          tenancy.scopeNodes({ at: q.at, under: q.under }),
          followed(em, c),
        ]);
        return { spaces: spacesOf(c, nodes, follows) };
      });
    }),
);

/**
 * One space's header: its name and kind, the nodes above and directly under it, whether the caller
 * follows, posts to or moderates it. A space outside the caller's reach is `not_found`.
 */
export const communitySpace = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/community/space" },
  async (q: { scopePath: Query<string> }): Promise<SpaceDetailWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const path = spacePath(q.scopePath, true);
      return run(a, async (em, c) => {
        // Outside the caller's reach is indistinguishable from a node that doesn't exist.
        if (!communitySpaceVisible(c.viewer, path)) throw APIError.notFound("space not found");
        const [{ nodes }, follows] = await Promise.all([
          tenancy.scopeNodes({ at: communityPathsAbove([path]), under: [path] }),
          followed(em, c),
        ]);
        const spaces = spacesOf(c, nodes, follows);
        const space = spaces.find((s) => s.scopePath === path);
        if (!space) throw APIError.notFound("space not found");
        const depth = path.split(".").length;
        const moderates = canModerate(a, path);
        const now = new Date();
        const pinnedCount = moderates
          ? await em.count(PostRow, {
              kind: "post",
              state: "published",
              scopePath: path,
              pinnedAt: { $ne: null },
              $or: [{ pinnedUntil: null }, { pinnedUntil: { $gt: now } }],
            })
          : null;
        return {
          space,
          ancestors: spaces.filter((s) => s.scopePath !== path && isWithin(path, s.scopePath)),
          children: spaces
            .filter(
              (s) =>
                s.scopePath.startsWith(`${path}.`) && s.scopePath.split(".").length === depth + 1,
            )
            .sort((x, y) => x.label.localeCompare(y.label)),
          canModerate: moderates,
          pinLimit: COMMUNITY_PINS_PER_SPACE,
          pinnedCount,
        };
      });
    }),
);

/** One space's pins, locked for the rest of the transaction (the three-pin limit holds). */
async function lockPins(em: Em, tenantId: string, scopePath: string): Promise<void> {
  await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
    `community-pins:${tenantId}:${scopePath}`,
  ]);
}

/**
 * Pin a published post on its own space (until `until`, or until unpinned), or unpin it. A
 * moderator of the post's node only; at most `COMMUNITY_PINS_PER_SPACE` pins in force per space.
 * Pinning again moves the post to the top of the pins and replaces its end date.
 */
export const setPostPin = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/community/posts/:postId/pin",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    postId: string;
    on: boolean;
    /** When the pin ends (ISO time), at most 30 days ahead; null or left out = until unpinned. */
    until?: string | null;
  }): Promise<PostWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const until = req.on && req.until ? new Date(req.until) : null;
      if (until && Number.isNaN(until.getTime()))
        throw APIError.invalidArgument("Pick a valid end date");
      const events: CommunityEvent[] = [];
      const out = await idempotent(
        idempotencyStore,
        idemScope(a, "setPostPin", req.idempotencyKey),
        async () =>
          run(a, async (em, c) => {
            const p = await memberPost(em, c, req.postId);
            const moderates = canModerate(a, p.scopePath);
            const now = new Date();
            if (req.on) {
              await lockPins(em, a.tenantID, p.scopePath);
              const pinnedHere = await em.count(PostRow, {
                kind: "post",
                state: "published",
                scopePath: p.scopePath,
                id: { $ne: p.id },
                pinnedAt: { $ne: null },
                $or: [{ pinnedUntil: null }, { pinnedUntil: { $gt: now } }],
              });
              const why = communityPinRefusal({
                moderates,
                kind: p.kind,
                state: p.state,
                isShare: !!p.sharedPostId,
                pinnedHere,
                until,
                now,
              });
              if (why)
                throw moderates ? APIError.failedPrecondition(why) : APIError.permissionDenied(why);
              p.pinnedAt = now;
              p.pinnedUntil = until;
              p.pinnedBy = userRef(a.userID);
            } else {
              if (!moderates)
                throw APIError.permissionDenied("Only a moderator of this space can unpin posts");
              p.pinnedAt = null;
              p.pinnedUntil = null;
              p.pinnedBy = null;
            }
            // Ids and an end date only: never the post's text.
            await recordAudit(a, a.tenantID, {
              action: req.on ? "community_post.pinned" : "community_post.unpinned",
              scopePath: p.scopePath,
              target: { type: "community_post", id: p.id, label: null },
              changes: [
                { field: "pinned", after: req.on, class: "internal" },
                { field: "pinnedUntil", after: until?.toISOString() ?? null, class: "internal" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            await em.flush();
            events.push(postEvent(p, a.userID));
            const [view] = await postViews(em, c, [p]);
            if (!view) throw APIError.notFound("post not found");
            return view;
          }),
      );
      await announce(a.tenantID, events);
      return out;
    }),
);
