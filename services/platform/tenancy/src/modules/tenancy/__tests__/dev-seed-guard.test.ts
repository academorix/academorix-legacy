import type * as EncoreModule from "encore.dev";
import type { EnvironmentMeta } from "encore.dev";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { db } from "../../../database/database";
import { devRunsHeld } from "../../../database/seeders/dev-seed-runs.seeder";
import { takeDevFoundingChoice } from "../../founding/services/founding-grants.service";

/*
 * The four open tenancy seeds stay public only because of their one local-dev guard (CTO ruling
 * 28 Nov, ACA-2654; lib/seed/open-dev-seed.ts `openDevSeedHere`): `seed`, `seedWorld`,
 * `startSeedWorld` and `devFoundingChoice`. Here Encore's runtime metadata (`appMeta()`, the only
 * thing the guard reads) is made to describe a deployed environment — staging, Encore dev, a
 * preview, production — and every one of the four, asked for its most damaging request (a
 * confirmed full reset where it takes one), must answer `not_found` with NO side effect: every
 * table of the tenancy database keeps its row count, no seed run is started in this process and
 * no founding choice is remembered. The same call made under the real local meta succeeds, so the
 * refusal is the guard's and not something else's.
 */

type Meta = Pick<EnvironmentMeta, "name" | "type" | "cloud">;

const forced = vi.hoisted((): { env: Meta | null } => ({ env: null }));

vi.mock("encore.dev", async (importOriginal) => {
  const real = await importOriginal<typeof EncoreModule>();
  return {
    ...real,
    appMeta: () => {
      const meta = real.appMeta();
      return forced.env ? { ...meta, environment: { ...meta.environment, ...forced.env } } : meta;
    },
  };
});

/** Staging-like and other deployed metas: each must refuse all four. */
const DEPLOYED: Meta[] = [
  { name: "staging-gcp", type: "production", cloud: "gcp" },
  { name: "staging-gcp", type: "development", cloud: "gcp" },
  { name: "staging-aws", type: "production", cloud: "aws" },
  { name: "dev", type: "development", cloud: "encore" },
  { name: "pr-7", type: "ephemeral", cloud: "aws" },
  { name: "local", type: "development", cloud: "gcp" },
  // type "test" is admitted only with the local cloud (CTO 28 Nov): encore test in a cloud is refused
  { name: "local", type: "test", cloud: "gcp" },
  { name: "local", type: "test", cloud: "aws" },
  { name: "local", type: "test", cloud: "encore" },
];

/** Production metas: each must refuse all four. */
const PRODUCTION: Meta[] = [
  { name: "production", type: "production", cloud: "aws" },
  { name: "production-aws", type: "production", cloud: "aws" },
  { name: "production-gcp", type: "production", cloud: "gcp" },
];

const EMAIL = "seed-guard@example.test";

/** Every table of the tenancy database with its row count, keyed `schema.table`. */
async function tableCounts(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const rows = db.query<{ name: string; n: number }>`
    SELECT t.table_schema || '.' || t.table_name AS name,
           (xpath('/row/n/text()', query_to_xml(
              format('SELECT count(*) AS n FROM %I.%I', t.table_schema, t.table_name),
              false, true, '')))[1]::text::int AS n
      FROM information_schema.tables t
     WHERE t.table_type = 'BASE TABLE'
       AND t.table_schema NOT IN ('pg_catalog', 'information_schema')
     ORDER BY 1`;
  for await (const r of rows) out.set(r.name, r.n);
  return out;
}

/** The four endpoints, each with its most damaging request for `meta`. */
const FOUR = (meta: Meta): { name: string; call: () => Promise<unknown> }[] => [
  { name: "seed", call: () => tenancy.seed({ demoPassword: "a-local-password-of-length" }) },
  { name: "seedWorld", call: () => tenancy.seedWorld({ reset: true, confirm: meta.name }) },
  {
    name: "startSeedWorld",
    call: () => tenancy.startSeedWorld({ reset: true, confirm: meta.name }),
  },
  {
    name: "devFoundingChoice",
    call: () => tenancy.devFoundingChoice({ email: EMAIL, founding: true }),
  },
];

afterEach(() => {
  forced.env = null;
});

describe("the four open tenancy seeds refuse every deployed environment (ACA-2654)", () => {
  it("answer not_found under staging-like and production metas, writing nothing", async () => {
    const before = await tableCounts();
    expect(before.has("public.tenants")).toBe(true);
    const runsBefore = devRunsHeld();

    for (const meta of [...DEPLOYED, ...PRODUCTION]) {
      forced.env = meta;
      for (const { name, call } of FOUR(meta))
        await expect(call(), `${name} under ${JSON.stringify(meta)}`).rejects.toMatchObject({
          code: "not_found",
        });
      forced.env = null;
    }

    expect(await tableCounts()).toEqual(before);
    expect(devRunsHeld()).toBe(runsBefore);
    expect(takeDevFoundingChoice(EMAIL)).toBeNull();
  });

  it("the same call passes under the real local meta, so the refusal above is the guard's", async () => {
    forced.env = null;
    await expect(tenancy.devFoundingChoice({ email: EMAIL, founding: true })).resolves.toEqual({
      ok: true,
    });
    expect(takeDevFoundingChoice(EMAIL)).toBe(true);
  });
});
