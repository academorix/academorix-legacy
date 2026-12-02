/*
 * The words of the shared console parts (`@academorix/console-kit`: the back arrow, the record
 * pager, inline help, and the list parts: the table, its filters, columns and foot, the error
 * state) from Oversight's catalogue (`oversight.kit.*`), in the active language with the
 * authority's terms; numbers and times in Oversight's digits and clock. With them, the pieces the
 * kit's list parts draw through Oversight (its error reading, offline and paused lines, picker and
 * sheet) and the person's density and table memory key. Mounted once in the app's `Host`, inside
 * `OversightI18n` (ACA-1292).
 */
import {
  ConsoleKitProvider,
  type ConsoleKitParts,
  type ConsoleKitSettings,
  type ConsoleKitText,
} from "@academorix/console-kit";
import { useMemo, type ReactNode } from "react";

import { ErrorState } from "@/components/error-state/error-state";
import { useI18n } from "@/components/i18n/i18n";
import { OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { OfflineState, StaleLine } from "@/components/stale-line/stale-line";
import { useDensity } from "@/functions/density.function";
import { useFmt } from "@/functions/format.function";

/** Where a table's layout is kept in this browser (unchanged from before the move). */
const TABLE_MEMORY_PREFIX = "academorix.oversight.table.";

/**
 * The line above rows that wait for the network.
 *
 * @param props.at - when the rows are from (ms since the epoch)
 * @param props.onRefresh - asks again
 */
function PausedLine({ at, onRefresh }: { at: number; onRefresh: () => void }) {
  return <StaleLine at={at} kind="paused" onRefresh={onRefresh} />;
}

/** The pieces the kit's list parts draw through Oversight. */
const PARTS: ConsoleKitParts = {
  ErrorState,
  OfflineState,
  PausedLine,
  Picker,
  Sheet: OverlaySheet,
};

/**
 * Hands the kit's parts Oversight's words, pieces and the person's settings.
 *
 * @param props.children - the app
 */
export function OversightConsoleKit({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { n, time } = useFmt();
  const { density } = useDensity();
  const text = useMemo<ConsoleKitText>(
    () => ({
      back: t("oversight.kit.back"),
      pagerLabel: t("oversight.kit.pager.label"),
      pagerPrevious: t("oversight.kit.pager.previous"),
      pagerNext: t("oversight.kit.pager.next"),
      pagerPosition: (index, total) => t("oversight.kit.pager.position", { index, total }),
      helpAbout: (label) => t("oversight.kit.help.about", { label }),
      helpChanges: t("oversight.kit.help.changes"),
      helpExample: t("oversight.kit.help.example"),
      helpLearnMore: t("oversight.kit.help.learnMore"),
      lockedWhy: (label) => t("oversight.kit.help.lockedWhy", { label }),

      retry: t("oversight.state.error.retry"),
      loading: t("oversight.state.loading"),

      rowOpen: (name) => t("oversight.kit.table.open", { name }),

      filtersLabel: t("oversight.kit.filters.label"),
      filtersActive: (count) => t("oversight.kit.filters.active", { count }),
      filtersActiveLabel: t("oversight.kit.filters.activeLabel"),
      filtersClearAll: t("oversight.kit.filters.clearAll"),
      filtersDone: t("oversight.kit.filters.done"),
      filterChip: (label, value) => t("oversight.picker.chip", { label, value }),

      tableColumns: t("oversight.kit.table.columns"),
      tableResetColumns: t("oversight.kit.table.resetColumns"),
      tableRowsPerPage: t("oversight.kit.table.rowsPerPage"),
      tablePerPage: (count) => t("oversight.kit.table.perPage", { count: n(count) }),
      tableShowing: (shown, total) =>
        t("oversight.kit.table.showing", { shown: n(shown), total: n(total) }),
      tableStaleSince: (at) =>
        t("oversight.kit.table.staleSince", { time: time(new Date(at).toISOString()) }),
      tableStaleData: t("oversight.kit.table.staleData"),
      tableEndOfList: t("oversight.kit.table.endOfList"),
      tableMoreFailed: t("oversight.kit.table.moreFailed"),
      tableLoadMore: t("oversight.kit.table.loadMore"),
      tableActionsFor: (name) => t("oversight.kit.table.actionsFor", { name }),
      tableActions: t("oversight.kit.table.actions"),
      tableSort: t("oversight.kit.table.sort"),
      tableSortBy: (column) => t("oversight.kit.table.sortBy", { column }),
      tableAscending: t("oversight.kit.table.ascending"),
      tableDescending: t("oversight.kit.table.descending"),
      tableClearFilters: t("oversight.kit.table.clearFilters"),
      tableNoMatchFor: (query) => t("oversight.kit.table.noMatchFor", { query }),
      tableNoMatch: t("oversight.kit.table.noMatch"),
      tableNoMatchHint: t("oversight.kit.table.noMatchHint"),
      tableEmptyTitle: t("oversight.kit.table.emptyTitle"),
      tableSelectLoaded: t("oversight.kit.table.selectLoaded"),
      tableSelect: (name) => t("oversight.kit.table.select", { name }),
      tableLoadedSelected: (loaded, total) =>
        t("oversight.kit.table.loadedSelected", { loaded: n(loaded), total: n(total) }),

      errorTitle: (category) => t(`oversight.kit.error.${category}.title`),
      errorBody: (category) => t(`oversight.kit.error.${category}.body`),
      errorRequestId: t("oversight.kit.error.requestId"),
      errorRetryIn: (clock) => t("oversight.kit.error.retryIn", { time: clock }),
      errorReload: t("oversight.kit.error.reload"),
      errorStepUp: t("oversight.auth.stepUp.open"),
    }),
    [t, n, time],
  );
  const settings = useMemo<ConsoleKitSettings>(
    () => ({ tableMemoryPrefix: TABLE_MEMORY_PREFIX, density }),
    [density],
  );
  return (
    <ConsoleKitProvider parts={PARTS} settings={settings} text={text}>
      {children}
    </ConsoleKitProvider>
  );
}
