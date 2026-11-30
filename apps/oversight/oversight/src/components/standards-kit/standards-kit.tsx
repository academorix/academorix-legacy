import type {
  PackStatus,
  PackStandardRow,
  StandardRenewal,
  StandardVerifier,
} from "@academorix/oversight-api";
import { Eye, PencilToSquare } from "@gravity-ui/icons";
import { Tabs } from "@heroui/react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";

import { LifecycleChip, StatusChip, type Lifecycle } from "@/components/kit-console/status-chip";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useSessionContext } from "@/functions/session.function";

/*
 * Words and marks the standards screens share (design canvas, boards CcStandards, CcStandard,
 * CcPackPublish, CcRulebook): a pack's status, how a standard is renewed and verified, and the
 * tabs that hold the packs and the rulebook as two parts of one section.
 */

const PACK = { foreign: { tone: "default", icon: Eye } } as const;

/** A pack's status as the shared lifecycle chip (draft, active, pending, published); another authority's pack has its own look. */
const PACK_LIFECYCLE: Record<Exclude<PackStatus, "foreign">, Lifecycle> = {
  in_force: "active",
  draft: "draft",
  awaiting_approval: "pending",
  published: "published",
};

export function PackStatusChip({ status }: { status: PackStatus }) {
  const { t } = useI18n();
  const label = t(`oversight.standards.status.${status}`);
  return status === "foreign" ? (
    <StatusChip icon={PACK.foreign.icon} label={label} tone={PACK.foreign.tone} />
  ) : (
    <LifecycleChip label={label} status={PACK_LIFECYCLE[status]} />
  );
}

/** A standard changed in the draft against the version in force. */
export function ChangedChip() {
  const { t } = useI18n();
  return (
    <StatusChip icon={PencilToSquare} label={t("oversight.standards.changed")} tone="accent" />
  );
}

export function useStandardWords() {
  const { t, td } = useI18n();
  const { list } = useFmt();
  return {
    /** A standard's title: the pack's own, or another authority's. */
    title: (row: { titleKey: string }, foreign = false) =>
      foreign
        ? td(`oversight.standards.foreign.${row.titleKey}`, row.titleKey)
        : td(`oversight.standard.${row.titleKey}`, row.titleKey),
    renewal: (renewal: StandardRenewal) => t(`oversight.standards.renewal.${renewal}`),
    verifier: (verifier: StandardVerifier) => t(`oversight.standards.verifier.${verifier}`),
    verifiers: (verifiers: readonly StandardVerifier[]) =>
      list(verifiers.map((v) => t(`oversight.standards.verifier.${v}`))),
    source: (source: PackStandardRow["source"]) =>
      source === "owner_record"
        ? t("oversight.standards.source.owner_record")
        : t(`oversight.source.${source}`),
  };
}

/**
 * Packs, Rulebook and Map rules: the parts of the Standards section, each with its own address
 * (ui.md "Tabs or segments": tabs move between parts and change the address). A part shows only
 * for a role whose sections include it: Map rules is the map section's page, so it has no entry
 * in the rail of its own.
 */

const TAB_ADDRESS = {
  packs: "/standards",
  rulebook: "/rulebook",
  maps: "/standards/maps",
} as const;
type StandardsTab = keyof typeof TAB_ADDRESS;
export function StandardsTabs({
  current,
  packs,
  rules,
  children,
}: {
  current: StandardsTab;
  packs?: number;
  rules?: number;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { n } = useFmt();
  const navigate = useNavigate();
  const sections = useSessionContext().can.sections;
  const standards = sections.includes("standards");
  const count = (value: number | undefined) =>
    value === undefined ? null : <span className="ms-1.5 text-muted tabular-nums">{n(value)}</span>;
  return (
    <Tabs
      selectedKey={current}
      onSelectionChange={(key) => {
        if (key !== current) void navigate(TAB_ADDRESS[String(key) as StandardsTab]);
      }}
    >
      <Tabs.ListContainer className="max-w-full overflow-x-auto">
        <Tabs.List aria-label={t("oversight.standards.tabs")}>
          {standards ? (
            <Tabs.Tab id="packs">
              {t("oversight.standards.tab.packs")}
              {count(packs)}
              <Tabs.Indicator />
            </Tabs.Tab>
          ) : null}
          {standards ? (
            <Tabs.Tab id="rulebook">
              {t("oversight.standards.tab.rulebook")}
              {count(rules)}
              <Tabs.Indicator />
            </Tabs.Tab>
          ) : null}
          {sections.includes("map") ? (
            <Tabs.Tab id="maps">
              {t("oversight.gisRules.nav")}
              <Tabs.Indicator />
            </Tabs.Tab>
          ) : null}
        </Tabs.List>
      </Tabs.ListContainer>
      <Tabs.Panel className="space-y-5 px-0 pt-4" id={current}>
        {children}
      </Tabs.Panel>
    </Tabs>
  );
}
