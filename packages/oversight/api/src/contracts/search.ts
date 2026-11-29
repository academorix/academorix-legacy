import type { AcademyLicenceSummary } from "./academies";
import type { AcademyRef, Band, LocalizedText } from "./common";

/*
 * SEARCH (design canvas, board CcRail: "Find an academy or licence", Command K): one read-only
 * search of the register, asked from the top bar of every page. It finds academies by name and
 * licences by number, inside the official's reach, and nothing else: there is no child, no
 * guardian, no athlete and no staff member in the results, whatever is typed. An official whose
 * role has no register gets `permission_denied`, the same answer as any other call outside a role.
 *
 * Each result is an academy; the field that matched says whether the words or the licence number
 * did, so the box can show the matching part. A result opens the academy's drawer
 * (`getEntity({ kind: "academy" })`) or, when the server lets it, its page.
 */

export interface SearchAcademiesQuery {
  /** What was typed: 1 to 80 characters. A licence number matches with or without its dashes. */
  q: string;
  /** Results to return: 1 to 20, default 8. */
  limit?: number;
}

export interface SearchResult {
  kind: "academy";
  academy: AcademyRef;
  /** Two letters for the initials tile. An academy never has a logo here. */
  initials: string;
  place?: LocalizedText;
  areaId: string;
  licence: AcademyLicenceSummary;
  band: Band;
  /** Which part of the academy the typed words matched. */
  matched: "name" | "licence" | "place";
  /** Whether the academy's page opens for this official (the drawer always does). */
  canOpenPage: boolean;
}

export interface SearchResults {
  q: string;
  /** Best matches first: a licence number match, then names that start with the words, then the rest. */
  items: readonly SearchResult[];
  /** Matches in all, which may be more than `items`. */
  total: number;
}

export interface SearchApi {
  /** Academies and licences matching the words, inside reach. Read only. */
  searchAcademies(query: SearchAcademiesQuery): Promise<SearchResults>;
}
