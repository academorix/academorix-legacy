import { api, type Query } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { authorityIdOf } from "../functions/authority-context";
import { figuresCache } from "../services/cache";
import {
  figuresFor,
  MAX_REGISTER_ROWS,
  readKeyOf,
  registerRowProblem,
  type FigureCounts,
  type LicenceStatus,
  type ReportsThrough,
} from "../functions/figures";
import { officialFor } from "../functions/route-guards";
import { readFigureCells, replaceRegister, workOutFigures } from "../services/store";

/*
 * The figures of the overview and the wall (ACA-845, CTO ruling of 26 Nov): read ONLY from the
 * precomputed cells, bounded to the caller's authority (RLS) and reach (figures.ts), cached 60 s,
 * counts of academies only.
 */

export interface FiguresRequest {
  /** A view filter: an office id or an area id, honoured only inside the caller's reach. */
  scope?: Query<string>;
}

export interface FiguresResponse {
  /** When the figures job last worked these out; null before its first run. */
  workedOutAt: string | null;
  /** The view filter applied, or null. */
  scope: string | null;
  figures: FigureCounts;
}

const SCOPE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** `GET /oversight/figures` — the overview's and the wall's counts, inside the caller's reach. */
export const getOversightFigures = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/oversight/figures",
    tags: ["authority"],
  },
  async (req: FiguresRequest): Promise<FiguresResponse> =>
    guard(async () => {
      const { authority } = officialFor("getOversightFigures");
      const scope = req.scope?.trim() || null;
      // A malformed scope is a scope that does not exist: not_found, like one outside reach.
      if (scope !== null && !SCOPE.test(scope))
        throw coded.notFound("oversight_not_found", "not found");
      const reach = {
        allReach: authority.allReach,
        officeIDs: authority.officeIDs,
        areaIDs: authority.areaIDs,
        sports: authority.sports,
      };
      const key = { authority: authority.authorityID, read: readKeyOf(reach, scope) };
      // Best effort: a miss or an unreachable cache reads through.
      const hit = await figuresCache.get(key).catch(() => undefined);
      if (hit) return JSON.parse(hit.body) as FiguresResponse;
      const { cells, workedOutAt } = await readFigureCells(authority.authorityID);
      const figures = figuresFor(cells, reach, scope);
      if (figures === null) throw coded.notFound("oversight_not_found", "not found");
      const out: FiguresResponse = { workedOutAt, scope, figures };
      await figuresCache.set(key, { body: JSON.stringify(out) }).catch(() => undefined);
      return out;
    }),
);

/** One register row on the wire. */
export interface RegisterAcademyInput {
  academyRef: string;
  officeIds: string[];
  areaPaths: string[];
  sports: string[];
  licenceStatus: LicenceStatus;
  licenceExpiresOn: string | null;
  reportsThrough: ReportsThrough;
  lastReportedOn: string | null;
}

export interface ReplaceRegisterRequest {
  authorityId: string;
  academies: RegisterAcademyInput[];
}

/**
 * Internal: replace an authority's register (the register import job and seeds; never a client) and
 * work its figures out at once. The authority comes from the calling job, never from an official's
 * request.
 */
export const replaceAuthorityRegister = api(
  { expose: false, method: "POST", path: "/internal/oversight/register" },
  async (req: ReplaceRegisterRequest): Promise<{ registerRows: number; cells: number }> =>
    guard(async () => {
      const authorityId = authorityIdOf(req.authorityId);
      if (req.academies.length > MAX_REGISTER_ROWS)
        throw coded.invalidArgument("invalid_input", `at most ${MAX_REGISTER_ROWS} academies`);
      const refs = new Set<string>();
      req.academies.forEach((a, i) => {
        const problem = registerRowProblem(a);
        if (problem) throw coded.invalidArgument("invalid_input", `academies[${i}].${problem}`);
        if (refs.has(a.academyRef))
          throw coded.invalidArgument("invalid_input", `academies[${i}].academyRef repeated`);
        refs.add(a.academyRef);
      });
      await replaceRegister(authorityId, req.academies);
      return workOutFigures(authorityId, new Date());
    }),
);
