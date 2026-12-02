/**
 * @file dsl-rota-seed.ts
 * @description Test-only seeding of safety's safeguarding lead rota (`dsl_rota`), replacing the
 * removed internal endpoint `syncDslRota` (ACA-3090, CTO ruling 2 Dec).
 *
 * In production the rota has one source: iam's `dsl` grants (`syncRotaMember` on
 * `iam.grant-changed`, the 15-minute `checkRotaFor` repair, and `enrolInRota` for a caller whose
 * own grants make them a lead). No endpoint takes a list of members any more. Suites that need a
 * given rota (an empty one for the "no lead" paths, or a lead without walking the grant flow) write
 * the rows here, straight into safety's table, exactly as the old endpoint did (the list replaces
 * the rota).
 *
 * Purpose: let tests set the rota without a production write path.
 * Boundary: test-only. Lives under a test path, is exported to no service module and is reachable
 * from no endpoint (dsl-rota-write-surface.test.ts checks both). Every call first asserts it runs
 * under a test runtime (`NODE_ENV === "test"` or Encore's environment type `test`) and throws
 * otherwise, before it touches the database.
 * Runtime: `encore test` (the write); the guard alone also runs under plain vitest.
 * Governing contract: Linear ACA-3090 (refs ACA-3088).
 */

/** One rota member as a test seeds it (user public id + display name). */
export interface SeedDslRotaMember {
  userId: string;
  name: string;
}

/** What the guard looks at: the process's NODE_ENV and Encore's environment type, when readable. */
export interface RotaSeedEnv {
  nodeEnv: string | undefined;
  encoreEnvType: string | null;
}

/**
 * Whether a rota seed may run here: only under a test runtime (vitest's `NODE_ENV=test`, or
 * Encore's `test` environment type). Pure.
 *
 * @param env - the process's NODE_ENV and Encore's environment type (null when not readable).
 * @returns true only for a test runtime.
 */
export function rotaSeedAllowed(env: RotaSeedEnv): boolean {
  return env.nodeEnv === "test" || env.encoreEnvType === "test";
}

/** Encore's environment type, or null outside an Encore runtime (plain vitest). */
async function encoreEnvType(): Promise<string | null> {
  try {
    const { appMeta } = await import("encore.dev");
    return appMeta().environment.type;
  } catch {
    return null;
  }
}

/**
 * Throw unless this process is a test runtime. Called at the start of every seed, at call time.
 *
 * @param given - the environment to judge (tests of the guard); absent = this process now.
 * @throws Error naming ACA-3090 when not under a test runtime.
 */
export async function assertRotaSeedAllowed(given?: RotaSeedEnv): Promise<void> {
  const env: RotaSeedEnv = given ?? {
    nodeEnv: process.env.NODE_ENV,
    encoreEnvType: await encoreEnvType(),
  };
  if (!rotaSeedAllowed(env))
    throw new Error(
      "seedDslRota is test-only (ACA-3090): the safeguarding lead rota comes from iam's dsl grants " +
        "in every other runtime",
    );
}

/**
 * Test only: set the academy's rota to exactly `members` (others are removed, existing members
 * renamed), as the removed `syncDslRota` did. The academy is the tenant given, never a caller's.
 *
 * @param tenantId - the academy's tenant public id.
 * @param members - the rota after the call (empty: nobody leads).
 * @returns how many members the rota now has.
 * @throws Error when not under a test runtime (before any database access).
 */
export async function seedDslRota(
  tenantId: string,
  members: readonly SeedDslRotaMember[],
): Promise<{ members: number }> {
  await assertRotaSeedAllowed();
  // Loaded only after the guard, so nothing here opens safety's database outside a test runtime.
  const [{ fromPublicId, withTenant }, { getOrm }, { DslRow }] = await Promise.all([
    import("@academorix/db"),
    import("../database/orm"),
    import("../database/entities/entities"),
  ]);
  fromPublicId("tenant", tenantId);
  for (const m of members) fromPublicId("user", m.userId);
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const keep = new Set(members.map((m) => m.userId));
    for (const r of await em.find(DslRow, {})) if (!keep.has(r.userId)) em.remove(r);
    for (const m of members) {
      const cur = await em.findOne(DslRow, { userId: m.userId as never });
      if (cur) Object.assign(cur, { name: m.name, updatedAt: new Date() });
      else
        em.create(DslRow, {
          tenantId: tenantId as never,
          userId: m.userId as never,
          name: m.name,
          updatedAt: new Date(),
        });
    }
    await em.flush();
    return { members: members.length };
  });
}
