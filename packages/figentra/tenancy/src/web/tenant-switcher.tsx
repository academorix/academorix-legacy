import { useState } from "react";

import { useTenant } from "../core/context";
import { cx, CheckIcon, TenantMark } from "./parts";

/*
 * The console's academy list: every academy the signed-in person belongs to, the current one
 * checked. Picking another calls the provider's `switchTenant` — `identity.switchTenant` on
 * the server, which validates the id against memberships. Meant for the sidebar's academy
 * drawer; renders a one-line note when there is nothing to switch to.
 */

export interface TenantSwitcherProps {
  className?: string;
  /** After a successful switch (e.g. close the drawer, go home). */
  onSwitched?: (tenantId: string) => void;
  /** Persona / role line under each academy. Defaults to the membership's personas. */
  describe?: (m: { tenant: { id: string; name: string }; personas: readonly string[] }) => string;
}

export function TenantSwitcher({ className, onSwitched, describe }: TenantSwitcherProps) {
  const { tenant, memberships, switchTenant, switching } = useTenant();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!tenant) return null;

  return (
    <div className={cx("flex flex-col gap-2", className)}>
      <ul aria-label="Your academies" className="flex flex-col gap-1.5" role="list">
        {memberships.map((m) => {
          const current = m.tenant.id === tenant.id;
          const busy = pending === m.tenant.id;
          return (
            <li key={m.tenant.id}>
              <button
                aria-busy={busy}
                aria-current={current ? "true" : undefined}
                aria-label={`${m.tenant.name}${current ? ", current academy" : ""}`}
                className={cx(
                  "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus",
                  current
                    ? "border-separator bg-surface-secondary"
                    : "border-separator bg-surface hover:bg-surface-secondary",
                  switching && !busy ? "opacity-60" : null,
                )}
                disabled={switching}
                type="button"
                onClick={async () => {
                  if (current) return onSwitched?.(m.tenant.id);
                  setPending(m.tenant.id);
                  setError(null);
                  try {
                    await switchTenant(m.tenant.id);
                    onSwitched?.(m.tenant.id);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Couldn't switch academy");
                  } finally {
                    setPending(null);
                  }
                }}
              >
                <TenantMark
                  color={m.tenant.brandColor}
                  logoUrl={m.tenant.logoUrl}
                  name={m.tenant.name}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className="bidi-name block truncate text-sm font-semibold text-foreground"
                    dir="auto"
                  >
                    {m.tenant.name}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {busy
                      ? "Switching…"
                      : (describe?.(m) ?? (m.personas.length ? m.personas.join(" · ") : "Console"))}
                  </span>
                </span>
                {current ? <CheckIcon className="size-4 shrink-0 text-success" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      {error ? (
        <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
          <span aria-hidden>⚠</span>
          <span>Warning: {error}</span>
        </p>
      ) : null}
    </div>
  );
}
