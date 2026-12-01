import { community, config, settings, tenancy } from "~encore/clients";

import {
  COMMUNITY_CAST,
  COMMUNITY_FOLLOWS,
  COMMUNITY_MODERATION_CONTACT,
  COMMUNITY_OWN_BODIES,
  COMMUNITY_POSTS,
  type TopUpCastKey,
  type TopUpScope,
} from "#lib/seed/top-up-content";
import type { DemoSeedContext } from "./demo-world-context.seeder";

/*
 * The demo top-up of the academy community (community/community; platform/service-kit/seed/top-up.ts): the Elite Sports
 * Academy's community with posts from its owner, admin, branch manager and coaches, comments and
 * replies from two families and an adult athlete, reactions, follows and one comment waiting for a
 * moderator. Everything goes through the community's own endpoints as the demo people (server-built
 * AuthData, never request input), so its gate, readiness rule, consent rule, audit and events all
 * run as in production; nothing is written to its tables directly.
 *
 *   - skipped, with the reason, where the module is off for the academy (flag `community`; on in
 *     staging by default) or where no content is planned (only Elite has the safeguarding lead the
 *     community's readiness gate asks for);
 *   - skipped where the academy's community already holds a post that is not the top-up's own;
 *   - a rerun finds its own posts, comments (read as their author) and reactions (`mine`) and adds
 *     only what is missing: it never edits, deletes or re-reacts (a repeated reaction or rules
 *     acceptance would update its row, so it is checked first, never repeated);
 *   - no child is named, no photo is used, nobody's consent is touched; the academy's own switches
 *     stay as they are (families comment and react; staff post).
 */

const SETTLE_MS = 90_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Names {
  /** The audience node a scope names, or null when the academy has no such node. */
  pathOf(scope: TopUpScope): string | null;
}

async function names(ctx: DemoSeedContext): Promise<Names> {
  const { teams } = await tenancy.structureTeams(ctx.owner);
  return {
    pathOf(scope) {
      if (scope.kind === "root") return ctx.rootPath;
      if (scope.kind === "branch")
        return teams.find((t) => t.branch?.name === scope.name)?.branch?.path ?? null;
      return teams.find((t) => t.name === scope.name && t.status === "active")?.scopePath ?? null;
    },
  };
}

/** The community's own answer about readiness, read as the owner; waits for the settings event. */
async function readyOrWhy(ctx: DemoSeedContext): Promise<string | null> {
  const owner = ctx.owner;
  let home = await community.communityHome(owner);
  if (home.paused.includes("moderationContact")) {
    // The academy has named nobody to moderate. Name the demo's contact ONLY when no value is stored
    // at all (`rowVersion` 0: no row, or a row a person reset): a stored value, even a blank one or
    // one a person set, is never overwritten. `expectedVersion: 0` makes the write itself insert-only
    // (the settings write checks it under the row lock and answers `aborted` if a row appeared since).
    const stored = await settings.effectiveValue(
      { key: "community.moderationContact", scope: "tenant" },
      owner,
    );
    if (!stored.overridden && stored.rowVersion === 0) {
      await settings.putValue(
        {
          idempotencyKey: ctx.key("community", "moderation-contact"),
          scope: "tenant",
          key: "community.moderationContact",
          value: COMMUNITY_MODERATION_CONTACT,
          expectedVersion: 0,
        },
        owner,
      );
    }
  }
  const until = Date.now() + SETTLE_MS;
  while (home.paused.length > 0 && Date.now() < until) {
    await ctx.beat().catch(() => {});
    await sleep(3_000);
    home = await community.communityHome(owner);
  }
  return home.paused.length ? `still paused: ${home.paused.join(", ")}` : null;
}

export async function seedCommunityTopUp(ctx: DemoSeedContext): Promise<string> {
  if (ctx.slug !== "elite")
    return "skipped: no community content is planned for this academy (the community opens only for an academy with a safeguarding lead, which the demo gives Elite only)";
  const owner = ctx.owner;
  const flag = await config.moduleFlag({ key: "community" }, owner);
  if (!flag.on)
    return "skipped: the community module is off for this academy (flag `community`; on in staging by default)";

  const at = await names(ctx);
  // Everyone the content names, as the person they are (their own login, their own role there).
  const who = new Map<TopUpCastKey, ReturnType<DemoSeedContext["as"]>>();
  const missing: string[] = [];
  const used = new Set<TopUpCastKey>();
  for (const p of COMMUNITY_POSTS) {
    used.add(p.author);
    for (const c of p.comments ?? []) {
      used.add(c.by);
      for (const r of c.replies ?? []) used.add(r.by);
    }
    for (const r of p.reactions ?? []) used.add(r.by);
  }
  for (const f of Object.keys(COMMUNITY_FOLLOWS)) used.add(f as TopUpCastKey);
  for (const key of used) {
    const m = COMMUNITY_CAST[key];
    const path = at.pathOf(m.scope);
    if (!ctx.userId(m.email) || !path) {
      missing.push(m.email);
      continue;
    }
    who.set(key, ctx.as(m.email, [[m.role, path]]));
  }
  if (missing.length)
    return `skipped: people or places missing in this academy: ${missing.join(", ")}`;
  const as = (key: TopUpCastKey) => who.get(key)!;

  const feed = await community.communityFeed({ limit: 30 }, owner);
  const foreign = feed.items.filter((p) => !COMMUNITY_OWN_BODIES.has(p.body)).length;
  if (foreign > 0 || feed.nextCursor)
    return `skipped: the community already holds posts of its own (${foreign}${feed.nextCursor ? "+" : ""})`;

  const why = await readyOrWhy(ctx);
  if (why) throw new Error(`the community is not open to post: ${why}`);

  // The rules each person accepts before posting or commenting (read first: accepting again would
  // update the row).
  let accepted = 0;
  for (const key of used) {
    const home = await community.communityHome(as(key));
    if (home.rulesAccepted) continue;
    await community.acceptRules(
      { idempotencyKey: ctx.key("community", "rules", key), version: home.rulesVersion },
      as(key),
    );
    accepted++;
  }

  const idOf = new Map(feed.items.map((p) => [p.body, p.id]));
  let posts = 0;
  let comments = 0;
  let replies = 0;
  let reactions = 0;
  let follows = 0;
  let held = 0;

  for (const p of COMMUNITY_POSTS) {
    let postId = idOf.get(p.body);
    if (!postId) {
      const path = at.pathOf(p.audience)!;
      const made = await community.createPost(
        {
          idempotencyKey: ctx.key("community", "post", p.key),
          scopePath: path,
          body: p.body,
        },
        as(p.author),
      );
      postId = made.id;
      posts++;
    }
    for (const [i, c] of (p.comments ?? []).entries()) {
      const existing = async (by: TopUpCastKey) =>
        (await community.communityComments({ targetType: "post", targetId: postId! }, as(by)))
          .comments;
      let list = await existing(c.by);
      let parent = list.find((x) => x.body === c.body);
      if (!parent) {
        parent = await community.addComment(
          {
            idempotencyKey: ctx.key("community", "comment", p.key, String(i)),
            targetType: "post",
            targetId: postId,
            body: c.body,
          },
          as(c.by),
        );
        comments++;
        if (parent.state === "held") held++;
      }
      for (const [j, r] of (c.replies ?? []).entries()) {
        list = await existing(r.by);
        const there = list.find((x) => x.id === parent!.id)?.replies.some((y) => y.body === r.body);
        if (there) continue;
        await community.addComment(
          {
            idempotencyKey: ctx.key("community", "reply", p.key, String(i), String(j)),
            targetType: "post",
            targetId: postId,
            body: r.body,
            parentCommentId: parent.id,
          },
          as(r.by),
        );
        replies++;
      }
    }
    for (const r of p.reactions ?? []) {
      // `mine` is the reader's own reaction: react only when there is none (a second reaction
      // would update the row).
      const seen = await community.communityPost({ postId }, as(r.by));
      if (seen.reactions.some((x) => x.mine)) continue;
      await community.setReaction(
        {
          idempotencyKey: ctx.key("community", "reaction", p.key, r.by),
          targetType: "post",
          targetId: postId,
          emoji: r.emoji,
        },
        as(r.by),
      );
      reactions++;
    }
  }

  for (const [key, scopes] of Object.entries(COMMUNITY_FOLLOWS) as [TopUpCastKey, TopUpScope[]][]) {
    const have = new Set((await community.communityFollows(as(key))).scopePaths);
    for (const s of scopes) {
      const path = at.pathOf(s);
      if (!path || have.has(path)) continue;
      await community.setFollow(
        { idempotencyKey: ctx.key("community", "follow", key, path), scopePath: path, on: true },
        as(key),
      );
      follows++;
    }
  }

  if (posts + comments + replies + reactions + follows + accepted === 0)
    return "already topped up: the community holds every post, comment and reaction of the top-up";
  return (
    `${posts} posts, ${comments} comments (${held} held for a moderator), ${replies} replies, ` +
    `${reactions} reactions, ${follows} follows, ${accepted} people accepted the rules`
  );
}
