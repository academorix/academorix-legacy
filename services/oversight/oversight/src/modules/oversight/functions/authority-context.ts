import { tryFromPublicId, withGlobal } from "@academorix/db";

import { coded } from "../../../../../../platform/service-kit/errors";

/*
 * The authority RLS dimension of this service (BACKEND-BRIEF section 6 row 3). An authority is a realm,
 * not a tenant: its tables are guarded by `app.authority_id`, never `app.tenant_id`, and an authority id
 * never goes into the tenant setting. `withGlobal` opens the transaction (and confines the role when the
 * platform role would bypass RLS); the setting is transaction-local, so a pooled connection never carries
 * it into the next request.
 */

type Orm = Parameters<typeof withGlobal>[0];
/** The transaction's EntityManager, as `withGlobal` hands it over. */
export type Em = Parameters<Parameters<typeof withGlobal>[1]>[0];

/** The authority id, checked to be an `aut_…` public id; anything else answers `not_found`. */
export function authorityIdOf(value: string): string {
  if (!tryFromPublicId("authority", value))
    throw coded.notFound("oversight_not_found", "not found");
  return value;
}

/** Run `fn` as one authority: its rows only (RLS USING) and writes for it only (WITH CHECK). */
export function withAuthority<T>(
  orm: Orm,
  authorityId: string,
  fn: (em: Em) => Promise<T>,
): Promise<T> {
  const id = authorityIdOf(authorityId);
  return withGlobal(orm, async (em) => {
    await em.execute("select set_config('app.authority_id', ?, true)", [id]);
    return fn(em);
  });
}

/**
 * The figures job's list of authorities to work out: SELECT only (the `_figures_job_list` policies),
 * on this service's three tables, never a write. Each authority's work then runs in `withAuthority`.
 */
export function withFiguresJobList<T>(orm: Orm, fn: (em: Em) => Promise<T>): Promise<T> {
  return withGlobal(orm, async (em) => {
    await em.execute("select set_config('app.oversight_figures_job', 'on', true)");
    return fn(em);
  });
}

/**
 * The answer media retention job's list of authorities holding a recording past its time: SELECT only
 * (the `visit_answer_recordings_purge_list` policy), never a write. Each authority's deletion then runs
 * in `withAuthority` (ACA-878).
 */
export function withAnswerMediaPurgeList<T>(orm: Orm, fn: (em: Em) => Promise<T>): Promise<T> {
  return withGlobal(orm, async (em) => {
    await em.execute("select set_config('app.oversight_answer_media_purge', 'on', true)");
    return fn(em);
  });
}

/**
 * The device key purge job's list of authorities holding a key past its last usable day: SELECT only
 * (the `inspector_device_keys_purge_list` policy), never a write. Each authority's deletion then runs
 * in `withAuthority` (ACA-860).
 */
export function withDeviceKeyPurgeList<T>(orm: Orm, fn: (em: Em) => Promise<T>): Promise<T> {
  return withGlobal(orm, async (em) => {
    await em.execute("select set_config('app.oversight_device_key_purge', 'on', true)");
    return fn(em);
  });
}
