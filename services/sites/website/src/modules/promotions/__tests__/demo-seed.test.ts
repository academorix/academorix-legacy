import { withGlobal } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { website } from "~encore/clients";

import { WEBSITE_PROMOTIONS } from "#lib/seed/top-up-content";
import { getOrm } from "../../../database/orm";
import {
  cleanTargets,
  copyProblems,
  hrefProblem,
  pickForPath,
  shownState,
} from "../functions/promotion-rule.function";

/*
 * The demo top-up of Academorix's own site (demo-data.ts, platform/service-kit/seed/top-up-content.ts): idempotent
 * (twice = the same rows), never updates or deletes a row that exists, writes no history row,
 * and the promotions it adds are valid by the service's own rules and show the way a demo needs
 * (live on the pricing page and the resources pages, waiting for a second operator, ended).
 */

const KEYS = WEBSITE_PROMOTIONS.map((p) => p.key);

interface Row {
  id: string;
  key: string;
  state: string;
  copy: unknown;
  targets: unknown;
  starts_at: Date | null;
  ends_at: Date | null;
  updated_at: Date;
  kind: string;
  priority: number;
  superseded_at: Date | null;
}

async function rows(): Promise<Row[]> {
  return withGlobal(await getOrm(), (em) =>
    em.execute<Row[]>(
      `SELECT id::text AS id, key, state, copy, targets, starts_at, ends_at, updated_at, kind,
              priority, superseded_at
         FROM website_promotions ORDER BY key, revision`,
    ),
  );
}

async function count(table: string): Promise<number> {
  const r = await withGlobal(await getOrm(), (em) =>
    em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`),
  );
  return Number(r[0]?.n ?? 0);
}

describe("website demo top-up", () => {
  afterAll(async () => {
    // Leave the shared test database as found: the promotions of this file go again.
    await withGlobal(await getOrm(), (em) =>
      em.execute("DELETE FROM website_promotions WHERE key = ANY(?::text[])", [
        `{${KEYS.join(",")}}`,
      ]),
    );
  });

  let before: Row[];
  let chips: number;
  let providers: number;
  let changes: number;
  beforeAll(async () => {
    before = (await rows()).filter((r) => !KEYS.includes(r.key));
    chips = await count("website_status_chips");
    providers = await count("website_providers");
    changes = await count("website_changes");
  });

  it("adds the promotions once; a second call adds nothing and reports them as there", async () => {
    const first = await website.seedWebsiteDemo();
    expect(first.created).toBe(WEBSITE_PROMOTIONS.length);
    expect(first.keys).toEqual(KEYS);
    const second = await website.seedWebsiteDemo();
    expect(second).toMatchObject({ created: 0, existing: WEBSITE_PROMOTIONS.length });
    expect((await rows()).filter((r) => KEYS.includes(r.key))).toHaveLength(KEYS.length);
  });

  it("never updates or deletes a row that was there, and invents no history", async () => {
    await website.seedWebsiteDemo();
    const after = (await rows()).filter((r) => !KEYS.includes(r.key));
    expect(after).toEqual(before);
    expect(await count("website_status_chips")).toBe(chips);
    expect(await count("website_providers")).toBe(providers);
    // website_changes names an operator who acted; the seed has none, so it writes nothing.
    expect(await count("website_changes")).toBe(changes);
  });

  it("its own rows are never updated by a rerun", async () => {
    const a = (await rows()).filter((r) => KEYS.includes(r.key));
    await website.seedWebsiteDemo();
    const b = (await rows()).filter((r) => KEYS.includes(r.key));
    expect(b).toEqual(a);
  });

  it("the promotions are valid by the service's own rules", () => {
    for (const p of WEBSITE_PROMOTIONS) {
      expect(copyProblems(p.copy, "none", ["en"]), p.key).toEqual([]);
      expect(hrefProblem(p.linkHref), p.key).toBeNull();
      expect("problems" in cleanTargets(p.targets), p.key).toBe(false);
      expect(p.key).toMatch(/^[a-z][a-z0-9_]{2,59}$/);
      expect(p.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(new Set(WEBSITE_PROMOTIONS.map((p) => p.id)).size).toBe(WEBSITE_PROMOTIONS.length);
  });

  it("a visitor sees the live ones where they are aimed, and not the waiting or ended ones", async () => {
    await website.seedWebsiteDemo();
    const now = new Date();
    const ranked = (await rows())
      .filter((r) => KEYS.includes(r.key))
      .map((r) => ({
        id: r.id,
        key: r.key,
        kind: r.kind,
        priority: r.priority,
        state: r.state,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        supersededAt: r.superseded_at,
        targets: r.targets as {
          mode: "all" | "groups" | "paths";
          groups: string[];
          paths: string[];
          excludePaths: string[];
        },
      }));
    const seen = (path: string) => pickForPath(ranked, path, now).map((r) => r.key);
    expect(seen("/pricing")).toEqual(["demo_safeguarding_callout"]);
    expect(seen("/resources/guides")).toEqual(["demo_guides_banner"]);
    expect(seen("/sports/tennis")).toEqual([]); // submitted: waits for a second operator
    expect(seen("/")).toEqual([]); // the ended bar shows nowhere
    const byKey = new Map(ranked.map((r) => [r.key, shownState(r, now)]));
    expect(byKey.get("demo_sports_banner")).toBe("submitted");
    expect(byKey.get("demo_support_hours_bar")).toBe("ended");
  });
});
