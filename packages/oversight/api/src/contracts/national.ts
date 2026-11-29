import type {
  AcademyRef,
  BandMix,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  SportKey,
} from "./common";

/*
 * NATIONAL view (boards CcNational and CcNationalAr): the authority above its offices, for an
 * official whose reach is the whole jurisdiction. Figures roll up, access never does: an
 * official sees each office as numbers about academies, and opening an office's list is a
 * separate step in that office's own log. Nothing here is a figure about children. An official
 * with a narrower reach, or without the section, is refused (`permission_denied`).
 */

export interface NationalOffice {
  officeId: string;
  /** The areas the office covers, widest names first. */
  areaIds: readonly string[];
  academies: number;
  scored: number;
  median: number;
  bands: BandMix;
  /** Academies whose last report did not arrive. */
  lateReports: number;
  correctiveOverdue: number;
  openCases: number;
}

/** What differs between offices, found by the server, most pressing first. */
export type NationalDifference =
  | {
      level: "warning";
      kind: "overdue_concentrated";
      officeId: string;
      count: number;
      total: number;
      oldest?: { due: IsoDate; academy: AcademyRef };
    }
  | {
      level: "info";
      kind: "highest_median";
      officeId: string;
      median: number;
      scored: number;
      academies: number;
    }
  | { level: "info"; kind: "not_scored"; officeId: string; count: number };

export interface NationalView {
  workedOutAt: IsoDateTime;
  offices: readonly NationalOffice[];
  total: Omit<NationalOffice, "officeId" | "areaIds">;
  differences: readonly NationalDifference[];
  organisation: {
    /** The officials whose reach is the whole jurisdiction and who lead it. */
    leaders: readonly OfficialRef[];
    /** A federation sees one sport across every office, as counts and never names. */
    federations: readonly { name: LocalizedText; sport: SportKey }[];
  };
}

export interface NationalApi {
  getNational(): Promise<NationalView>;
}
