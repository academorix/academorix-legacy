import type { SearchApi, SearchResult } from "../contracts/search";
import { ApiError } from "../core/errors";
import { academyInitials, inReach } from "./reach";
import type { FixtureRuntime } from "./runtime";
import type { WorldAcademy } from "./world";

/*
 * SEARCH on sample data: the register, read only. It looks at academy names (every language the
 * academy has), the places they name and licence numbers, inside the caller's reach, and returns
 * academies only. Nothing about a child, a guardian or a member of staff can be found here: those
 * records are not searched at all, so there is nothing to leave out of a result.
 */

const MAX_QUERY = 80;
const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 20;

/** Lower case, and only letters and digits: "SP-DXB-2023-0412" and "spdxb20230412" are one. */
const flat = (s: string) => s.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** The same, but keeping single spaces between words, for "starts a word" tests. */
const words = (s: string) =>
  s
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

interface Hit {
  academy: WorldAcademy;
  matched: SearchResult["matched"];
  rank: number;
}

function match(a: WorldAcademy, typed: string): Hit | null {
  const q = words(typed);
  const compact = flat(typed);
  if (!compact) return null;
  if (flat(a.licence.number).includes(compact))
    return {
      academy: a,
      matched: "licence",
      rank: flat(a.licence.number).startsWith(compact) ? 0 : 1,
    };
  const names = Object.values(a.name).map(words);
  if (names.some((n) => n.startsWith(q))) return { academy: a, matched: "name", rank: 2 };
  if (names.some((n) => ` ${n}`.includes(` ${q}`))) return { academy: a, matched: "name", rank: 3 };
  if (names.some((n) => n.includes(q))) return { academy: a, matched: "name", rank: 4 };
  const place = a.place ? Object.values(a.place).map(words) : [];
  if (place.some((p) => p.includes(q))) return { academy: a, matched: "place", rank: 5 };
  return null;
}

export function searchFixture(rt: FixtureRuntime): SearchApi {
  return {
    searchAcademies: ({ q, limit = DEFAULT_LIMIT }) =>
      rt.read("searchAcademies", () => {
        const caller = rt.caller("academies");
        const typed = typeof q === "string" ? q.trim() : "";
        if (typed.length < 1 || typed.length > MAX_QUERY)
          throw new ApiError("invalid_argument", "Type 1 to 80 characters.", [
            { field: "q", message: "1 to 80 characters" },
          ]);
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
          throw new ApiError("invalid_argument", "The limit is 1 to 20.", [
            { field: "limit", message: "1 to 20" },
          ]);
        const hits = caller.world.academies
          .filter((a) => inReach(caller, a))
          .map((a) => match(a, typed))
          .filter((h): h is Hit => h !== null)
          .sort((x, y) => x.rank - y.rank || x.academy.name.en.localeCompare(y.academy.name.en));
        return {
          q: typed,
          total: hits.length,
          items: hits.slice(0, limit).map(({ academy: a, matched }): SearchResult => ({
            kind: "academy",
            academy: { id: a.id, name: a.name },
            initials: academyInitials(a.name.en),
            place: a.place,
            areaId: a.areaId,
            licence: {
              number: a.licence.number,
              status: a.licence.status,
              validTo: a.licence.validTo,
              date: a.licence.date,
            },
            band: a.band,
            matched,
            canOpenPage: true,
          })),
        };
      }),
  };
}
