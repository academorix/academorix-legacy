/*
 * What an app lends the kit's list parts (the table, the filters, the foot): the pieces that read
 * the app's own world (its error reading and step-up, its network line, its searchable picker,
 * its sheet over the scrim) and the person's settings (density, where a table's layout is kept).
 * The kit stays product-neutral (AGENTS.md): it draws these through the app, never imports them.
 * Each app hands them to `ConsoleKitProvider` once, beside its words (ACA-1292).
 */
import { createContext, useContext, type ComponentType, type ReactNode } from "react";

/** How tight the person wants lists: more, thinner rows where denser. */
export type KitDensity = "comfortable" | "compact" | "dense";

/** One choice in the app's picker. */
export interface KitPickerOption {
  id: string;
  label: string;
}

/** What the kit asks of the app's one way to choose a value (a searchable list). */
export interface KitPickerProps {
  /** Names the control (and is its label unless `chip`). */
  label: string;
  options: readonly KitPickerOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  /** A chip whose value names itself ("20 per page"): no label above it. */
  chip?: "value";
  className?: string;
}

/** What the kit asks of the app's sheet over the scrim (a phone's filters, columns). */
export interface KitSheetProps {
  /** The sheet's title and accessible name. */
  title: string;
  /** The sheet's foot (its "Done"). */
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

/** What the kit asks of the app's error state. */
export interface KitErrorStateProps {
  /** The failure as the app's client threw it; the app reads it. */
  error: unknown;
  /** The same read again, when the failure allows it. */
  onRetry?: () => void;
  /** Inside a panel or a drawer section: start-aligned, no tall padding. */
  compact?: boolean;
}

/** The app's pieces the kit's list parts draw. */
export interface ConsoleKitParts {
  /** The error state of a list that failed with nothing to show (usually wraps `ErrorNote`). */
  ErrorState: ComponentType<KitErrorStateProps>;
  /** No network and nothing to show yet: say so, never a skeleton that does not end. */
  OfflineState: ComponentType<{ onRetry: () => void }>;
  /** The line above rows that wait for the network: their time and "Refresh". */
  PausedLine: ComponentType<{ at: number; onRefresh: () => void }>;
  /** The app's one way to choose a value. */
  Picker: ComponentType<KitPickerProps>;
  /** The app's sheet over the scrim, used at phone width. */
  Sheet: ComponentType<KitSheetProps>;
}

/** The person's settings the kit's parts follow. */
export interface ConsoleKitSettings {
  /** Prefix of the localStorage key a table's layout is kept under (`<prefix><tableId>`). */
  tableMemoryPrefix: string;
  /** The person's density. */
  density: KitDensity;
}

/** The settings when an app gives none. */
export const DEFAULT_KIT_SETTINGS: ConsoleKitSettings = {
  tableMemoryPrefix: "console-kit.table.",
  density: "comfortable",
};

/** The parts of the nearest `ConsoleKitProvider` (null when it was given none). */
export const KitPartsContext = createContext<ConsoleKitParts | null>(null);

/** The settings of the nearest `ConsoleKitProvider`. */
export const KitSettingsContext = createContext<ConsoleKitSettings>(DEFAULT_KIT_SETTINGS);

/**
 * The app's pieces, from the nearest `ConsoleKitProvider`.
 *
 * @returns the parts the app lent the kit
 * @throws when no provider above the caller was given `parts`
 */
export function useKitParts(): ConsoleKitParts {
  return requireKitParts(useContext(KitPartsContext));
}

/**
 * The provider's parts, or a clear error when there are none (kept free of React for the tests).
 *
 * @param parts - what the context holds
 * @returns the parts
 * @throws when `parts` is null
 */
export function requireKitParts(parts: ConsoleKitParts | null): ConsoleKitParts {
  if (!parts) {
    throw new Error(
      "@academorix/console-kit: give ConsoleKitProvider the app's `parts` before drawing a list part.",
    );
  }
  return parts;
}

/**
 * The person's settings, from the nearest `ConsoleKitProvider` (the defaults without one).
 *
 * @returns the settings
 */
export function useKitSettings(): ConsoleKitSettings {
  return useContext(KitSettingsContext);
}
