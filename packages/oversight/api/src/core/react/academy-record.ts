import type { AcademyDocumentsQuery } from "../../contracts/academy-record";
import { useOversightRead, useOversightWrite } from "./hooks";

/** An academy's documents, with the server's own filters. */
export const useAcademyDocuments = (query: AcademyDocumentsQuery, enabled = true) =>
  useOversightRead("academy_record", "getAcademyDocuments", query, {
    enabled,
    keepPrevious: true,
  });

/** What is at each of an academy's branches, and their premises approvals. */
export const useAcademyFacilities = (academyId: string, enabled = true) =>
  useOversightRead("academy_record", "getAcademyFacilities", { academyId }, { enabled });

/** What an academy shares with the authority. */
export const useAcademyShared = (academyId: string, enabled = true) =>
  useOversightRead("academy_record", "getAcademyShared", { academyId }, { enabled });

/** Opens a document through a signed link. The opening is recorded and shows in the Shared tab. */
export const useOpenAcademyDocument = () =>
  useOversightWrite("openAcademyDocument", ["academy_record", "audit"]);

/** Asks the licence registry again; the academy's page shows the new day. */
export const useCheckLicenceRegistry = () =>
  useOversightWrite("checkLicenceRegistry", ["academies", "academy_record"]);

/** The invitation again, to an academy that has not accepted the link. */
export const useRemindAcademyLink = () =>
  useOversightWrite("remindAcademyLink", ["academy_record", "setup"]);
