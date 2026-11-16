import { isApiError, type AccessRole } from "@academorix/oversight-api";
import { CircleCheck, CircleDashed, CircleExclamation, Clock } from "@gravity-ui/icons";
import { clsx } from "clsx";
import { createContext, useCallback, useContext, type ReactNode } from "react";

import { ToneChip } from "@/components/kit";
import { OverlaySheet, type OverlayWidth } from "@/components/overlay";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import type { SettingsSheetName } from "@/lib/settings-window";

/*
 * The parts every section of the Settings window shares: the centred settings column, the sheet
 * a section stacks on the window (one scrim: the window steps back), a reference that keeps its
 * direction, a role's name, a status word with its shape, and how a refused write is said.
 */

interface Stack {
  /** Stacks a sheet on the window. One at a time. */
  show: (sheet: ReactNode) => void;
  /** Stacks a form that has its own name in the address (`?sheet=`): a reload keeps it. */
  open: (name: SettingsSheetName) => void;
  hide: () => void;
}
const StackContext = createContext<Stack>({ show: () => {}, open: () => {}, hide: () => {} });
export const SettingsStackProvider = StackContext.Provider;
export const useSettingsStack = () => useContext(StackContext);

/** A sheet stacked on the Settings window: a form, or one record of a section. */
export function SubSheet({
  title,
  kicker,
  width = "narrow",
  dirty,
  footer,
  children,
}: {
  title: string;
  kicker?: ReactNode;
  width?: OverlayWidth;
  dirty?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { hide } = useSettingsStack();
  return (
    <OverlaySheet
      dirty={dirty}
      footer={footer}
      kicker={kicker}
      level={1}
      title={title}
      width={width}
      onBack={hide}
      onClose={hide}
    >
      {children}
    </OverlaySheet>
  );
}

/** One section's page: the settings column (720 at most), or the full width for a table or editor. */
export function SettingsPage({
  title,
  description,
  actions,
  wide = false,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** Buttons at the end of the head. One primary. */
  actions?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={clsx("mx-auto w-full space-y-5", wide ? "max-w-[1400px]" : "max-w-[720px]")}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="type-page-title">{title}</h2>
          {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </div>
  );
}

/** A block of a section with its own small title. */
export function Block({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-3 rounded-surface bg-surface p-4 shadow-surface sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-section-title">{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** A label with its value under it, for facts that are read, not edited. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

/** A reference, an address or a file name: Latin, never mirrored. */
export function Ltr({ children, mono = true }: { children: ReactNode; mono?: boolean }) {
  return (
    <bdi
      className={clsx("break-all", mono && "font-mono text-[length:max(0.92em,12px)]")}
      dir="ltr"
    >
      {children}
    </bdi>
  );
}

/** A main role or an extra role, in the authority's words. */
export function useRoleName() {
  const { td } = useI18n();
  return useCallback(
    (role: AccessRole | string) =>
      role === "reviewer" || role === "approver"
        ? td(`oversight.access.role.${role}`, role)
        : td(`oversight.role.${role}`, role),
    [td],
  );
}

export type StateTone = "done" | "waiting" | "problem" | "off";

/** A status as a shape and a word, never colour alone. */
export function StateChip({ tone, label }: { tone: StateTone; label: string }) {
  return tone === "done" ? (
    <ToneChip icon={CircleCheck} label={label} tone="success" />
  ) : tone === "waiting" ? (
    <ToneChip icon={Clock} label={label} tone="warning" />
  ) : tone === "problem" ? (
    <ToneChip icon={CircleExclamation} label={label} tone="danger" />
  ) : (
    <ToneChip icon={CircleDashed} label={label} tone="default" />
  );
}

/**
 * How a refused write is said: the catalogue message for the server's reason
 * (`<prefix><reason>`), else for its code, else the generic one. Never the server's own words.
 */
export function useFail(prefix: string) {
  const { t, td } = useI18n();
  return useCallback(
    (error: unknown) => {
      const generic = t("oversight.settings.error.generic");
      if (!isApiError(error)) return notify.error(generic);
      const byCode = td(`oversight.settings.error.${error.code}`, generic);
      notify.error(error.reason ? td(`${prefix}${error.reason}`, byCode) : byCode);
    },
    [t, td, prefix],
  );
}
