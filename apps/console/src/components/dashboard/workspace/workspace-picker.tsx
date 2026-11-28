import { markInk } from "@academorix/domain";

import { useI18n } from "@/lib/i18n";
import { ArrowRight, CircleCheck } from "@gravity-ui/icons";
import { clsx } from "clsx";

import type { Workspace } from "@/lib/workspace-directory";
import { workspaceHost } from "@/lib/workspace-host";

/*
 * The workspace picker — one card per academy the account belongs to: logo, name, the
 * account's role there, and when it was last active. Used by sign-in (after the email
 * step, when there's more than one) and by the sidebar's academy switcher.
 */

export function WorkspaceLogo({
  workspace,
  size = 40,
  initialsAsArt = false,
}: {
  workspace: Pick<Workspace, "name" | "logoUrl" | "brandColor">;
  size?: number;
  /**
   * Draw the initials as the tile's artwork (generated content), not as text. For a button whose
   * name already says the academy: the initials are part of the logo, not a label a person speaks.
   */
  initialsAsArt?: boolean;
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
      className="shrink-0 rounded-surface object-cover"
      height={size}
      src={workspace.logoUrl}
      width={size}
    />
  ) : (
    <span
      aria-hidden
      className={clsx(
        "grid shrink-0 place-items-center rounded-surface font-display font-black italic",
        initialsAsArt && "before:content-[attr(data-initials)]",
      )}
      data-initials={initialsAsArt ? initials : undefined}
      style={{
        width: size,
        height: size,
        background: workspace.brandColor,
        color: markInk(workspace.brandColor),
        fontSize: size * 0.42,
      }}
    >
      {initialsAsArt ? null : initials}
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
  const { t, format } = useI18n();
  const lastActive = (iso: string | null) =>
    iso
      ? t("auth.security.lastActive", { date: format.relative(iso) })
      : t("console.workspace.neverOpened");
  return (
    <ul aria-label={t("console.workspace.workspacePicker.yourAcademies")} className="space-y-2">
      {workspaces.map((w) => {
        const current = w.tenantId === currentTenantId;
        return (
          <li key={w.slug}>
            <button
              aria-current={current || undefined}
              aria-describedby={`ws-${w.slug}-meta`}
              className={clsx(
                "flex w-full items-center gap-3 rounded-control border border-separator bg-surface p-3 text-start transition-colors",
                "hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                "disabled:cursor-not-allowed disabled:opacity-60",
                "aria-[current=true]:border-(--lit-edge) aria-[current=true]:bg-accent-soft",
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
                  {t.dynamic(`console.shell.role.${w.role}`, w.role)} ·{" "}
                  {w.available ? lastActive(w.lastActiveAt) : t("console.workspace.notAvailable")}
                  <span className="font-mono"> · {workspaceHost(w.slug) ?? w.slug}</span>
                </span>
              </span>
              {current ? (
                <span
                  className="type-small inline-flex items-center gap-1 text-muted"
                  data-selected-mark=""
                >
                  <CircleCheck aria-hidden className="size-4" />{" "}
                  {t("console.care.safety.incidents.current")}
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
