import type { PackPublishQuery } from "../../contracts/standards";
import { useOversightRead, useOversightWrite } from "./hooks";

/** The packs: the version in force, the draft and another authority's pack. */
export const useStandardPacks = () => useOversightRead("standards", "listStandardPacks");

/** One pack with its standards, pillar by pillar. */
export const useStandardPack = (packId: string | null) =>
  useOversightRead(
    "standards",
    "getStandardPack",
    { packId: packId ?? "" },
    { enabled: packId !== null, keepPrevious: true },
  );

/** One standard: what it asks, how academies meet it, its versions and the draft's change. */
export const useStandard = (standardId: string | null) =>
  useOversightRead(
    "standards",
    "getStandard",
    { standardId: standardId ?? "" },
    { enabled: standardId !== null },
  );

/** What a change of a standard would do today, before it is saved. */
export const useStandardChangeEffect = (
  query: { standardId: string; gate: boolean; grace: "keep" | "none" } | null,
) =>
  useOversightRead(
    "standards",
    "getStandardChangeEffect",
    query ?? { standardId: "", gate: false, grace: "keep" },
    { enabled: query !== null, keepPrevious: true },
  );

export const useSaveStandardChange = () =>
  useOversightWrite("saveStandardChange", ["standards", "access", "session"]);

/** The publish steps of the draft, worked out for the dates asked about. */
export const usePackPublish = (query: PackPublishQuery = {}, enabled = true) =>
  useOversightRead("standards", "getPackPublish", query, { enabled, keepPrevious: true });

export const useRequestPackPublication = () =>
  useOversightWrite("requestPackPublication", ["standards", "access", "session"]);

export const useApprovePackPublication = () =>
  useOversightWrite("approvePackPublication", ["standards"]);

export const useRulebook = () => useOversightRead("standards", "getRulebook");

export const useRule = (ruleId: string | null) =>
  useOversightRead("standards", "getRule", { ruleId: ruleId ?? "" }, { enabled: ruleId !== null });

export const useSendRuleDraft = () => useOversightWrite("sendRuleDraft", ["standards"]);

export const useDiscardRuleDraft = () => useOversightWrite("discardRuleDraft", ["standards"]);
