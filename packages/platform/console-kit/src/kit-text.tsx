/*
 * The words the kit's parts say (the back arrow's name, "5 of 7", "About {label}", "Load more").
 * The kit holds no sentence of its own (AGENTS.md "Product-neutral"): each app mounts
 * `ConsoleKitProvider` once, above every screen, with the words from its own catalogue in the
 * active language, and (for the list parts) the pieces and settings of `kit-parts.tsx`. Numbers and
 * times reach the words raw: the app writes them in its language's digits and clock.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";

import type { ErrorCategory } from "./error-state";
import {
  DEFAULT_KIT_SETTINGS,
  KitPartsContext,
  KitSettingsContext,
  type ConsoleKitParts,
  type ConsoleKitSettings,
} from "./kit-parts";

/** Every word a kit part speaks, in the app's active language. */
export interface ConsoleKitText {
  /** The name of a sub-page's back arrow ("Back"). */
  back: string;
  /** The name of the record pager's group ("Previous and next record"). */
  pagerLabel: string;
  /** The pager's previous button ("Previous record"). */
  pagerPrevious: string;
  /** The pager's next button ("Next record"). */
  pagerNext: string;
  /** Where the record sits in the list ("5 of 7"), numbers in the language's own digits. */
  pagerPosition(index: number, total: number): string;
  /** The name of an inline help button ("About {label}"). */
  helpAbout(label: string): string;
  /** The heading of the help card's "what it changes" part. */
  helpChanges: string;
  /** The heading of the help card's example. */
  helpExample: string;
  /** The help card's "Learn more" action. */
  helpLearnMore: string;
  /** The name of a lock button ("Why {label} is not available"). */
  lockedWhy(label: string): string;

  /** "Try again": the same read again. */
  retry: string;
  /** What a list says while its first rows are on their way ("Loading"). */
  loading: string;

  /** The name of a card that opens its record ("Open {name}"). */
  rowOpen(name: string): string;

  /** The filter control's name ("Filters"). */
  filtersLabel: string;
  /** The filter control's name while some are set ("Filters, {count} active"). */
  filtersActive(count: number): string;
  /** The name of the row of active filter chips. */
  filtersActiveLabel: string;
  /** "Clear all": every filter back to none. */
  filtersClearAll: string;
  /** "Done": closes the filters or columns sheet on a phone. */
  filtersDone: string;
  /** An active filter's chip as one phrase ("{label}: {value}"). */
  filterChip(label: string, value: string): string;

  /** The column customizer's name ("Columns"). */
  tableColumns: string;
  /** "Reset columns". */
  tableResetColumns: string;
  /** The page size control's name ("Rows per page"). */
  tableRowsPerPage: string;
  /** One page size ("{count} per page"). */
  tablePerPage(count: number): string;
  /** The foot's count ("Showing {shown} of {total}"). */
  tableShowing(shown: number, total: number): string;
  /** A refresh failed: the rows are from `at` (ms since the epoch) ("Showing data from {time}"). */
  tableStaleSince(at: number): string;
  /** A refresh failed and the rows' time is not known. */
  tableStaleData: string;
  /** The foot at the end of a list of more than one page ("That's everything."). */
  tableEndOfList: string;
  /** A following page failed while the rows stay ("Couldn't load more."). */
  tableMoreFailed: string;
  /** "Load more". */
  tableLoadMore: string;
  /** The row menu's name ("Actions for {name}"). */
  tableActionsFor(name: string): string;
  /** The row menu column's hidden header ("Actions"). */
  tableActions: string;
  /** The card view's sort menu ("Sort"). */
  tableSort: string;
  /** The sort menu while sorted ("Sort: {column}"). */
  tableSortBy(column: string): string;
  /** "Ascending". */
  tableAscending: string;
  /** "Descending". */
  tableDescending: string;
  /** The filtered-empty state's action ("Clear filters"). */
  tableClearFilters: string;
  /** No row matches the search ("No results for "{query}""). */
  tableNoMatchFor(query: string): string;
  /** No row matches the filters. */
  tableNoMatch: string;
  /** The filtered-empty state's general hint. */
  tableNoMatchHint: string;
  /** An empty list's title when the page gives none. */
  tableEmptyTitle: string;
  /** The header box's name ("Select the loaded rows"). */
  tableSelectLoaded: string;
  /** A row's box ("Select {name}"). */
  tableSelect(name: string): string;
  /** Every loaded row is ticked but more match ("{loaded} of {total} selected: the loaded rows"). */
  tableLoadedSelected(loaded: number, total: number): string;

  /** An error state's title, per category. */
  errorTitle(category: ErrorCategory): string;
  /** An error state's line under the title, per category. */
  errorBody(category: ErrorCategory): string;
  /** The label before the server's request id ("Reference"). */
  errorRequestId: string;
  /** The retry while the server's wait counts down ("Try again in {clock}"). */
  errorRetryIn(clock: string): string;
  /** "Reload the page". */
  errorReload: string;
  /** Opens the app's step-up ("Confirm it's you"). */
  errorStepUp: string;
}

const TextContext = createContext<ConsoleKitText | null>(null);

/**
 * Hands the kit's parts their words, and (for the list parts) the app's pieces and the person's
 * settings. Mount it once, inside the app's language provider and above every screen; pass values
 * that only change when the language, the density or the app does.
 *
 * @param props.text - the words, from the app's catalogue
 * @param props.parts - the app's pieces the list parts draw (`kit-parts.tsx`); needed before a
 *   list part is drawn
 * @param props.settings - the person's settings (density, where a table's layout is kept)
 * @param props.children - the app
 */
export function ConsoleKitProvider({
  text,
  parts,
  settings,
  children,
}: {
  text: ConsoleKitText;
  parts?: ConsoleKitParts;
  settings?: Partial<ConsoleKitSettings>;
  children: ReactNode;
}) {
  const prefix = settings?.tableMemoryPrefix ?? DEFAULT_KIT_SETTINGS.tableMemoryPrefix;
  const density = settings?.density ?? DEFAULT_KIT_SETTINGS.density;
  const merged = useMemo<ConsoleKitSettings>(
    () => ({ tableMemoryPrefix: prefix, density }),
    [prefix, density],
  );
  return (
    <TextContext.Provider value={text}>
      <KitPartsContext.Provider value={parts ?? null}>
        <KitSettingsContext.Provider value={merged}>{children}</KitSettingsContext.Provider>
      </KitPartsContext.Provider>
    </TextContext.Provider>
  );
}

/**
 * The words of the nearest `ConsoleKitProvider`.
 *
 * @returns the app's words for the kit
 * @throws when no provider is mounted above the caller, so a missing provider shows in the first run
 *   of the screen instead of as a blank button name
 */
export function useKitText(): ConsoleKitText {
  return requireKitText(useContext(TextContext));
}

/**
 * The provider's value, or a clear error when there is none (kept free of React for the tests).
 *
 * @param text - what the context holds
 * @returns the words
 * @throws when `text` is null
 */
export function requireKitText(text: ConsoleKitText | null): ConsoleKitText {
  if (!text) {
    throw new Error(
      "@academorix/console-kit: mount ConsoleKitProvider (with the app's words) above this screen.",
    );
  }
  return text;
}
