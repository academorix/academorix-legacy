import { AI_NOTICE_VERSION, screenCommunityText } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import {
  ai,
  commerce,
  community,
  competitions as competition,
  config,
  player_development as development,
  finance,
  notifications,
  people,
  safety,
  scheduling,
  settings,
  org_structure as structure,
  tenancy,
  video_analysis,
  website,
} from "~encore/clients";

import { isDemoWorldAddress } from "#lib/seed/demo-accounts";
import { buildDemoWorld } from "#lib/seed/demo-world";
import type { SeedEnvironment } from "#lib/seed/policy";
import {
  TOP_UP_FILLED_TABLES,
  TOP_UP_MODE,
  TOP_UP_SERVICES,
  parseTopUpStep,
  topUpAllowed,
  topUpStepNames,
} from "#lib/seed/top-up";
import {
  COMMUNITY_CAST,
  COMMUNITY_FOLLOWS,
  COMMUNITY_MODERATION_CONTACT,
  COMMUNITY_OWN_BODIES,
  COMMUNITY_POSTS,
  HELD_COMMENT_BODY,
  TOP_UP_OWNERS,
  WEBSITE_PROMOTIONS,
} from "#lib/seed/top-up-content";
import { authAs, grant, idem } from "#lib/testing";
import { opsAdmitted, opsAllowed, seedModeOf } from "../database/seeders/demo-ops.seeder";
import { demoStepNames, demoTenants } from "../database/seeders/demo-run.seeder";
import { runTopUpStep } from "../database/seeders/demo-topup.seeder";

/*
 * The demo top-up (platform/service-kit/seed/top-up.ts, tenancy/demo-topup*.ts): a mode of the demo-world run that
 * fills ONLY the services added after the world was first loaded. Pure checks first (the mode, the
 * refusals, the steps, the invented content), then one run against a seeded demo world: what each
 * service gets, a second run changes nothing, nothing that existed is lost, another academy sees
 * none of it, and an academy whose community already has posts of its own is left alone.
 */

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

describe("top-up: where it may run (the demo world's own policy, never weakened)", () => {
  const key = "t".repeat(40);
  const production: SeedEnvironment[] = [
    { name: "production", type: "production", cloud: "aws" },
    { name: "prod", type: "production", cloud: "encore" },
    { name: "prod", type: "development", cloud: "encore" },
    // Plain `staging`, the old environment awaiting deletion, is refused whatever its type (ACA-2016, CTO 24 Nov).
    // Rule: a47ab79530 "fix(seed): staging-gcp and staging-aws only; plain staging refused; production named (ACA-2016)".
    { name: "staging", type: "production", cloud: "aws" },
    { name: "staging", type: "development", cloud: "encore" },
  ];
  const allowed: SeedEnvironment[] = [
    { name: "local", type: "development", cloud: "local" },
    { name: "test", type: "test", cloud: "local" },
    { name: "dev", type: "development", cloud: "encore" },
    { name: "pr-12", type: "ephemeral", cloud: "encore" },
    { name: "staging-gcp", type: "production", cloud: "gcp" },
    { name: "staging-aws", type: "development", cloud: "aws" },
  ];

  it("is refused in production, with or without the valid key, and in an unknown environment", () => {
    for (const env of production) {
      expect(topUpAllowed(env), env.name).toBe(false);
      expect(opsAllowed(env, "top-up"), env.name).toBe(false);
      expect(opsAdmitted(env, "top-up", key, key), env.name).toBe(false);
    }
    const unknown = { name: "ci", type: "test", cloud: "aws" };
    expect(topUpAllowed(unknown)).toBe(false);
    expect(opsAdmitted(unknown, "top-up", key, key)).toBe(false);
    // Exact names only (a47ab79530): a look-alike of staging-gcp / staging-aws is refused too.
    for (const name of ["staging-gcp-2", "staging-eu"])
      expect(topUpAllowed({ name, type: "development", cloud: "gcp" }), name).toBe(false);
  });

  it("is allowed exactly where the demo world is, and then only with the valid key", () => {
    for (const env of allowed) {
      expect(topUpAllowed(env), env.name).toBe(true);
      expect(opsAllowed(env, "top-up"), env.name).toBe(opsAllowed(env, "seed"));
      expect(opsAdmitted(env, "top-up", key, key), env.name).toBe(true);
      expect(opsAdmitted(env, "top-up", `${key}x`, key), env.name).toBe(false);
      expect(opsAdmitted(env, "top-up", undefined, key), env.name).toBe(false);
      expect(opsAdmitted(env, "top-up", key, undefined), env.name).toBe(false);
    }
  });

  it("is asked for by `mode: top-up` and by nothing else spelled differently", () => {
    expect(seedModeOf("top-up")).toBe(TOP_UP_MODE);
    expect(seedModeOf("topup")).toBeNull();
    expect(seedModeOf("TOP-UP")).toBeNull();
    expect(seedModeOf("seed")).toBe("seed");
    expect(seedModeOf(undefined)).toBe("seed");
  });

  it("the trigger answers not_found without the key, as for the other modes", async () => {
    expect(
      await code(
        tenancy.seedDemo({ seedKey: "w".repeat(40), idempotencyKey: idem(), mode: "top-up" }),
      ),
    ).toBe("not_found");
    expect(await code(tenancy.seedDemo({ idempotencyKey: idem(), mode: "top-up" }))).toBe(
      "not_found",
    );
  });
});

describe("top-up: the steps", () => {
  it("one run: tenants, website, site-sync, then community and video per academy, coverage last", () => {
    expect(topUpStepNames(["elite", "ace"])).toEqual([
      "topup.tenants",
      "topup.website",
      "topup.site-sync",
      "topup.community.elite",
      "topup.community.ace",
      "topup.video.elite",
      "topup.video.ace",
      "topup.coverage",
    ]);
    expect(demoStepNames("top-up")).toEqual(
      topUpStepNames(buildDemoWorld().tenancy.tenants.map((t) => t.slug)),
    );
    // No purge, no people, no tenancy, no area of the base run: a top-up creates no academy.
    expect(demoStepNames("top-up").some((n) => !n.startsWith("topup."))).toBe(false);
  });

  it("a step name says its area and academy", () => {
    expect(parseTopUpStep("topup.community.elite")).toEqual({ area: "community", slug: "elite" });
    expect(parseTopUpStep("topup.site-sync")).toEqual({ area: "site-sync", slug: null });
    expect(parseTopUpStep("tenancy.elite")).toBeNull();
  });

  it("covers exactly the four services, and its tables are named", () => {
    expect([...TOP_UP_SERVICES]).toEqual(["website", "site-sync", "community", "video-analysis"]);
    expect(Object.keys(TOP_UP_FILLED_TABLES)).toEqual(["community", "video-analysis"]);
  });

  it("with no demo academy the run stops at the first step and says what to do", async () => {
    await expect(
      runTopUpStep("topup.tenants", null, { demoTenants: async () => [] }),
    ).rejects.toThrow(/run the demo world first/);
    await expect(
      runTopUpStep("topup.nothing", null, { demoTenants: async () => [] }),
    ).rejects.toThrow(/unknown top-up step/);
  });
});

describe("top-up: the invented content", () => {
  const world = buildDemoWorld();

  it("is made of demo people at demo addresses, in roles that may do what they do", () => {
    for (const m of Object.values(COMMUNITY_CAST)) {
      expect(isDemoWorldAddress(m.email), m.email).toBe(true);
      expect(
        world.demoAccounts.some((a) => a.email === m.email),
        m.email,
      ).toBe(true);
    }
    // The other academies' owners are at the reserved `.example` domain (demo-world.ts).
    for (const email of Object.values(TOP_UP_OWNERS))
      expect(isDemoWorldAddress(email) || email.endsWith(".example"), email).toBe(true);
    for (const p of COMMUNITY_POSTS) expect(COMMUNITY_CAST[p.author].kind, p.key).toBe("staff");
    for (const p of COMMUNITY_POSTS)
      for (const c of p.comments ?? []) {
        expect(Object.keys(COMMUNITY_CAST)).toContain(c.by);
        for (const r of c.replies ?? []) expect(Object.keys(COMMUNITY_CAST)).toContain(r.by);
      }
    for (const key of Object.keys(COMMUNITY_FOLLOWS))
      expect(COMMUNITY_CAST[key as keyof typeof COMMUNITY_CAST].kind).toBe("family");
  });

  it("stays inside the community's own limits, and the text filter passes everything but the one held comment", () => {
    const keys = new Set<string>();
    for (const p of COMMUNITY_POSTS) {
      expect(keys.has(p.key), p.key).toBe(false);
      keys.add(p.key);
      expect(p.body.length).toBeLessThanOrEqual(2000);
      // Staff posts run the filter too (no contact-details rule for staff).
      expect(screenCommunityText(p.body, [], { contactDetails: false }).flagged, p.key).toBe(false);
      for (const c of p.comments ?? []) {
        expect(c.body.length).toBeLessThanOrEqual(500);
        expect(screenCommunityText(c.body, [], { contactDetails: true }).flagged, c.body).toBe(
          c.body === HELD_COMMENT_BODY,
        );
        for (const r of c.replies ?? [])
          expect(screenCommunityText(r.body, [], { contactDetails: true }).flagged, r.body).toBe(
            false,
          );
      }
    }
    expect(COMMUNITY_OWN_BODIES.size).toBe(COMMUNITY_POSTS.length);
  });

  it("names no child and uses no photo; the only phone number is the demo's reserved one", () => {
    const children = world.athletes.filter(
      (a) => Date.now() - Date.parse(a.dateOfBirth) < 18 * 365.25 * 86_400_000,
    );
    const text = COMMUNITY_POSTS.flatMap((p) => [
      p.body,
      ...(p.comments ?? []).flatMap((c) => [c.body, ...(c.replies ?? []).map((r) => r.body)]),
    ]).join("\n");
    for (const a of children) {
      expect(text, `${a.firstName} ${a.lastName}`).not.toMatch(
        new RegExp(`\\b${a.firstName}\\b`, "i"),
      );
    }
    expect(HELD_COMMENT_BODY).toContain("+971 4 555 0100");
    expect([...text.matchAll(/\+971[\d ]+/g)].map((m) => m[0].trim())).toEqual(["+971 4 555 0100"]);
    for (const p of COMMUNITY_POSTS) expect(p).not.toHaveProperty("fileIds");
    for (const p of WEBSITE_PROMOTIONS) expect(JSON.stringify(p)).not.toMatch(/https?:\/\//);
  });
});

describe("top-up: one run over a seeded demo world", () => {
  const SLUGS = ["elite", "ace", "dunes"];
  let ids: Record<string, string>;
  let owner: ReturnType<typeof authAs>;
  let aceOwner: ReturnType<typeof authAs>;
  let r1: Awaited<ReturnType<typeof tenancy.runDemoSeed>>;
  let r2: Awaited<ReturnType<typeof tenancy.runDemoSeed>>;
  let base0: Map<string, number>;
  let base1: Map<string, number>;
  let topUp1: Map<string, number>;
  let topUp2: Map<string, number>;

  const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** Rows per `service.table` of the services the top-up fills, over the demo academies. */
  const topUpRows = async () => {
    const tenantIds = Object.values(ids);
    const out = new Map<string, number>();
    for (const r of [
      await community.demoCoverage({ tenantIds }),
      await video_analysis.demoCoverage({ tenantIds }),
    ])
      for (const t of r.tables) out.set(`${r.service}.${t.table}`, t.rows);
    return out;
  };
  /** The base world's own services, summed (never allowed to shrink). */
  const baseRows = async () => {
    const tenantIds = Object.values(ids);
    const out = new Map<string, number>();
    for (const [name, call] of [
      ["people", () => people.demoCoverage({ tenantIds })],
      ["scheduling", () => scheduling.demoCoverage({ tenantIds })],
      ["structure", () => structure.demoCoverage({ tenantIds })],
      ["finance", () => finance.demoCoverage({ tenantIds })],
      ["commerce", () => commerce.demoCoverage({ tenantIds })],
      ["development", () => development.demoCoverage({ tenantIds })],
    ] as const)
      out.set(
        name,
        (await call()).tables.reduce((n, t) => n + t.rows, 0),
      );
    return out;
  };
  const settled = async () => {
    let last = -1;
    for (let i = 0; i < 20; i++) {
      const now = [...(await baseRows()).values()].reduce((a, b) => a + b, 0);
      if (now === last) return;
      last = now;
      await sleep(3_000);
    }
  };

  beforeAll(async () => {
    // `encore test` registers a Pub/Sub subscriber only once its module is imported: the ones the
    // top-up's services read through (competition's teams, safety's rota and families, the
    // community's athlete facts and settings, video's consents), as coverage.test.ts does for all.
    await import("../../../../../academorix/coaching/competitions/src/modules/competition/listeners/subscriptions.listener");
    await import("../../../../../academorix/care/safety/src/modules/read_model/listeners/wiring.listener");
    await import("../../../../../academorix/care/safety/src/modules/read_model/actions/internal.action");
    await import("../../../../../academorix/comms/community/src/modules/data_lifecycle/actions/lifecycle.action");
    await import("../../../../../academorix/comms/community/src/modules/access/listeners/settings-read.listener");
    await import("../../../../../academorix/coaching/video-analysis/src/modules/match_analysis/actions/internal.action");
    const seeded = await tenancy.seed({});
    ids = Object.fromEntries(seeded.tenants.map((t) => [t.slug, t.tenantId]));
    const reem = seeded.users.find((u) => u.email === "reem@elite.academy")!.userId;
    owner = authAs({
      tenantID: ids.elite!,
      userID: reem,
      grants: [grant("owner", "elite")],
      name: "Reem Aziz",
    });
    aceOwner = authAs({
      tenantID: ids.ace!,
      userID: reem,
      grants: [grant("owner", "ace")],
      name: "Reem Aziz",
    });
    // The base world's competition (a league with one played fixture: the match to analyse) and
    // the safeguarding rota the community's readiness asks for (both built by events).
    for (let i = 0; i < 20; i++) {
      await notifications.seedCompetitionDemo({ tenantIds: Object.values(ids) });
      if ((await competition.competitions({}, { authData: owner })).competitions.length > 0) break;
      await sleep(5_000);
    }
    // Up to three minutes: in a whole-service run other test files seed the same database and the
    // rota (built by events) can take far longer than when this file runs alone.
    for (let i = 0; i < 60; i++) {
      if ((await safety.dslRotaMembers({ authData: owner })).userIds.length > 0) break;
      await sleep(3_000);
    }
    // Video is on in staging by default and off here; Elite's AI is switched on by its owner.
    for (const tenantId of [ids.elite!, ids.ace!])
      await config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId,
          key: "video.analysis",
          value: true,
          reason: "demo top-up test",
        },
        { authData: operator },
      );
    await ai.updateAiSettings(
      {
        idempotencyKey: idem(),
        acceptedNotice: AI_NOTICE_VERSION,
        enabled: true,
        provider: "anthropic",
        monthlyCap: null,
      },
      { authData: owner },
    );
    await settled();
    base0 = await baseRows();
    r1 = await tenancy.runDemoSeed({ mode: "top-up" });
    topUp1 = await topUpRows();
    r2 = await tenancy.runDemoSeed({ mode: "top-up" });
    topUp2 = await topUpRows();
    await settled();
    base1 = await baseRows();
  }, 900_000);

  const detail = (r: typeof r1, name: string) => r.steps.find((s) => s.name === name)?.detail ?? "";

  it("is a top-up: no purge, no new academy, every step ran and nothing failed", () => {
    expect(r1.mode).toBe("top-up");
    expect(r1.purge).toBeNull();
    expect(r1.passwordAccounts).toBe(0);
    expect(r1.tenants.map((t) => t.slug).sort()).toEqual(SLUGS.slice().sort());
    expect(r1.tenants.every((t) => !t.created)).toBe(true);
    expect(r1.steps.map((s) => s.name)).toEqual(topUpStepNames(SLUGS));
    expect(r1.steps.filter((s) => !s.ok)).toEqual([]);
    expect(r1.coverage.empty).toEqual([]);
    expect(r1.coverage.unreadable).toEqual([]);
    expect(r1.coverage.withRows).toBe(r1.coverage.tables);
  }, 60_000);

  it("website: the promotions are added", () => {
    expect(detail(r1, "topup.website")).toMatch(/promotions added/);
    expect(detail(r1, "topup.site-sync")).toMatch(/nothing to seed/);
  });

  it("community (Elite): posts, comments, reactions and follows, one comment held for a moderator", async () => {
    expect(detail(r1, "topup.community.elite")).toMatch(
      new RegExp(`^${COMMUNITY_POSTS.length} posts, \\d+ comments \\(1 held for a moderator\\)`),
    );
    expect(topUp1.get("community.posts")).toBe(COMMUNITY_POSTS.length);
    expect(topUp1.get("community.comments")).toBeGreaterThan(8);
    expect(topUp1.get("community.reactions")).toBeGreaterThan(12);
    expect(topUp1.get("community.follows")).toBeGreaterThanOrEqual(6);
    expect(topUp1.get("community.rules_acceptances")).toBeGreaterThanOrEqual(8);
    // Seen as the owner: the posts, the families' comments and one waiting in the moderator's queue.
    const feed = await community.communityFeed({ limit: 30 }, { authData: owner });
    expect(feed.items.map((p) => p.body).sort()).toEqual(COMMUNITY_POSTS.map((p) => p.body).sort());
    const queue = await community.moderationQueue({ authData: owner });
    expect(queue.items.length).toBeGreaterThanOrEqual(1);
  });

  it("community (Ace, Dunes): skipped with the reason, nothing written", () => {
    for (const slug of ["ace", "dunes"])
      expect(detail(r1, `topup.community.${slug}`)).toMatch(/^skipped: no community content/);
  });

  it("video (Elite): one analysed match from the fake runner, waiting for the coach's review", () => {
    expect(detail(r1, "topup.video.elite")).toMatch(/^1 match run \(review\): \d+ tracks/);
    expect(topUp1.get("video-analysis.video_matches")).toBe(1);
    expect(topUp1.get("video-analysis.video_jobs")).toBe(1);
    expect(topUp1.get("video-analysis.video_events")).toBeGreaterThan(0);
    expect(topUp1.get("video-analysis.video_track_identities")).toBeGreaterThan(0);
    for (const slug of ["ace", "dunes"])
      expect(detail(r1, `topup.video.${slug}`)).toMatch(/^skipped: /);
  });

  it("a second run is the same rows: it finds its own work and adds nothing", () => {
    expect(r2.steps.filter((s) => !s.ok)).toEqual([]);
    expect(topUp2).toEqual(topUp1);
    expect(detail(r2, "topup.community.elite")).toMatch(/^already topped up/);
    expect(detail(r2, "topup.video.elite")).toMatch(
      /^skipped: the academy already holds 1 video match\(es\)/,
    );
    expect(detail(r2, "topup.website")).toMatch(/^0 promotions added/);
  });

  it("never deletes: nothing of the base world shrank", () => {
    for (const [name, n] of base0) expect(base1.get(name) ?? 0, name).toBeGreaterThanOrEqual(n);
  });

  it("tenant isolation: another academy has none of Elite's community or match, and cannot read them", async () => {
    for (const slug of ["ace", "dunes"]) {
      const rows = new Map(
        [
          ...(await community.demoCoverage({ tenantIds: [ids[slug]!] })).tables,
          ...(await video_analysis.demoCoverage({ tenantIds: [ids[slug]!] })).tables,
        ].map((t) => [t.table, t.rows]),
      );
      for (const t of ["posts", "comments", "reactions", "video_matches", "video_events"])
        expect(rows.get(t), `${slug}.${t}`).toBe(0);
    }
    const fixtures = await competition.competitions({}, { authData: owner });
    const fixtureId = (
      await competition.fixtures(
        { competitionId: fixtures.competitions[0]!.id, oursOnly: true },
        { authData: owner },
      )
    ).fixtures.find((f) => f.status === "completed" && f.result !== null)!.id;
    // Ace's owner (the video module is on for Ace too, so a refusal is not the flag's) asks for it.
    expect(await code(video_analysis.videoMatches({ fixtureId }, { authData: aceOwner }))).toBe(
      "not_found",
    );
    const own = await video_analysis.videoMatches({ fixtureId }, { authData: owner });
    expect(own.matches).toHaveLength(1);
  });

  it("a community that already has a post of its own is left alone", async () => {
    await community.createPost(
      { idempotencyKey: idem(), scopePath: "elite", body: "A post written by the academy itself" },
      { authData: owner },
    );
    const before = (await topUpRows()).get("community.posts");
    let state = await runTopUpStep("topup.tenants", null, { demoTenants });
    state = await runTopUpStep("topup.community.elite", state, { demoTenants });
    expect(state.steps.at(-1)).toMatchObject({ name: "topup.community.elite", ok: true });
    expect(state.steps.at(-1)!.detail).toMatch(
      /^skipped: the community already holds posts of its own/,
    );
    expect((await topUpRows()).get("community.posts")).toBe(before);
  }, 120_000);

  it("the moderation contact is set once, as a new value, and a rerun leaves it as it is", async () => {
    const stored = await settings.effectiveValue(
      { key: "community.moderationContact", scope: "tenant" },
      { authData: owner },
    );
    expect(stored.value).toBe(COMMUNITY_MODERATION_CONTACT);
    // One write by the first run (version 1); the second run found it and did not write again.
    expect(stored.rowVersion).toBe(1);
  });

  it("video: a runner other than the fake one starts nothing (never a metered job)", async () => {
    const setRunner = (value: string | null) =>
      config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "global",
          key: "video.analysis.runner",
          value,
          reason: "demo top-up test",
        },
        { authData: operator },
      );
    const before = (await topUpRows()).get("video-analysis.video_jobs");
    await setRunner("batch");
    try {
      let state = await runTopUpStep("topup.tenants", null, { demoTenants });
      state = await runTopUpStep("topup.video.elite", state, { demoTenants });
      expect(state.steps.at(-1)).toMatchObject({ name: "topup.video.elite", ok: true });
      expect(state.steps.at(-1)!.detail).toMatch(
        /^skipped: the video runner is "batch", not "fake"/,
      );
    } finally {
      await setRunner(null);
    }
    expect((await topUpRows()).get("video-analysis.video_jobs")).toBe(before);
  }, 120_000);

  it("the website's own part is added once, whatever is run", async () => {
    expect((await website.seedWebsiteDemo()).created).toBe(0);
  });

  it("the local variant: POST /dev/seed-world with topUp runs the mode, and never with a reset", async () => {
    const r = await tenancy.seedWorld({ topUp: true });
    expect(r.mode).toBe("top-up");
    expect(r.steps.filter((s) => !s.ok)).toEqual([]);
    expect(await code(tenancy.seedWorld({ topUp: true, reset: true, confirm: "test" }))).toBe(
      "invalid_argument",
    );
  }, 300_000);
});
