import { fromPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";

import type { AuthData } from "../../../../../../lib/auth-data";
import { coachedFixture, NOT_FOUND } from "../../match_analysis/services/access";
import { VideoMatchRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/** The match, when the caller coaches its fixture's team (else not_found). */
export async function coachedMatchFor(a: AuthData & { tenantID: string }, id: string) {
  if (!id || !id.startsWith("vmt_")) throw APIError.notFound(NOT_FOUND);
  fromPublicId("videoMatch", id);
  const m = await withTenant(await getOrm(), a, (em) =>
    em.findOne(VideoMatchRow, { id: id as never }),
  );
  if (!m) throw APIError.notFound(NOT_FOUND);
  const fixture = await coachedFixture(a, m.fixtureId);
  if (fixture.teamId !== m.teamId) throw APIError.notFound(NOT_FOUND);
  return { m, fixture };
}
