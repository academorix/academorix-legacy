import { ArrowRight, CircleCheck } from "@gravity-ui/icons";
import { clsx } from "clsx";

import type { Workspace } from "@/lib/workspace-directory";

import { ROLE_LABEL } from "./labels";

/*
 * The workspace picker — one card per academy the account belongs to: logo, name, the
 * account's role there, and when it was last active. Used by sign-in (after the email
 * step, when there's more than one) and by the sidebar's academy switcher.
 */

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function lastActiveLabel(iso: string | null): string {
  if (!iso) return "Not opened on this device yet";
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  const [value, unit]: [number, Intl.RelativeTimeFormatUnit] =
    abs < 3600
      ? [Math.round(diff / 60), "minute"]
      : abs < 86400
        ? [Math.round(diff / 3600), "hour"]
        : abs < 86400 * 30
          ? [Math.round(diff / 86400), "day"]
          : [Math.round(diff / (86400 * 30)), "month"];
  return `Last active ${rtf.format(value, unit)}`;
}

export function WorkspaceLogo({
  workspace,
  size = 40,
}: {
  workspace: Pick<Workspace, "name" | "logoUrl" | "brandColor">;
  size?: number;
}) {
  const initials = workspace.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return workspace.logoUrl ? (
    <img
      alt=""
      className="shrink-0 rounded-md object-cover"
      height={size}
      src={workspace.logoUrl}
      width={size}
    />
  ) : (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-md font-display font-black text-white italic"
      style={{ width: size, height: size, background: workspace.brandColor, fontSize: size * 0.42 }}
    >
      {initials}
    </span>
  );
}

export function WorkspacePicker({
  workspaces,
  currentTenantId,
  pendingSlug,
  onPick,
}: {
  workspaces: readonly Workspace[];
  /** The academy the session is in now (switcher). */
  currentTenantId?: string | null;
  pendingSlug?: string | null;
  onPick: (w: Workspace) => void;
}) {
  return (
    <ul aria-label="Your academies" className="space-y-2">
      {workspaces.map((w) => {
        const current = w.tenantId === currentTenantId;
        return (
          <li key={w.slug}>
            <button
              aria-current={current || undefined}
              aria-describedby={`ws-${w.slug}-meta`}
              className={clsx(
                "flex w-full items-center gap-3 rounded-lg border border-separator bg-surface p-3 text-start transition-colors",
                "hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                "disabled:cursor-not-allowed disabled:opacity-60",
                current && "border-(--mark)",
              )}
              disabled={!w.available || pendingSlug === w.slug}
              type="button"
              onClick={() => onPick(w)}
            >
              <WorkspaceLogo workspace={w} />
              <span className="min-w-0 flex-1">
                <span className="bidi-name block truncate font-semibold" dir="auto">
                  {w.name}
                </span>
                <span className="type-small block truncate text-muted" id={`ws-${w.slug}-meta`}>
                  {ROLE_LABEL[w.role] ?? w.role} ·{" "}
                  {w.available ? lastActiveLabel(w.lastActiveAt) : "Not available yet"}
                  <span className="font-mono"> · {w.slug}.academorix.app</span>
                </span>
              </span>
              {current ? (
                <span className="type-small inline-flex items-center gap-1 text-muted">
                  <CircleCheck aria-hidden className="size-4" /> Current
                </span>
              ) : (
                <ArrowRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
