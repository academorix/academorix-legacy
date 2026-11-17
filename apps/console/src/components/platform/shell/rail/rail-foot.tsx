import { avatarRoleFor, fullName } from "@academorix/domain";
import { fromDomainRole, ACADEMORIX_ROLES } from "@academorix/iam";
import { Link } from "react-router";
import { clsx } from "clsx";

import { PoweredBy } from "@/components/appearance/powered-by";
import { navItemById } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { useCanOpen } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { useLabel, useT } from "@/lib/i18n";

import { OPEN_ACCOUNT_EVENT } from "../../events";

/*
 * The rail foot: Settings, the account button with the person's avatar, and "Powered by Academorix"
 * (shown under an academy brand). The account button opens today's account drawer until the account
 * menu (R1-06) replaces it. Folded, the foot is the two icons.
 */

const roleLabel = (role: string) => {
  const key = fromDomainRole(role);
  return key ? ACADEMORIX_ROLES[key].label : role;
};

const ROW =
  "flex min-h-9 w-full items-center gap-2 rounded-control px-2 text-start hover:bg-default focus-visible:outline-2 focus-visible:outline-focus";

export function RailFoot({
  folded,
  currentSettings,
}: {
  folded: boolean;
  currentSettings: boolean;
}) {
  const t = useT();
  const label = useLabel();
  const canOpen = useCanOpen();
  const { me } = useConsoleSession();
  const settings = navItemById("settings");
  const settingsName = settings ? label("nav.item", "settings", settings.label) : "";
  const name = me ? fullName(me.user) : "";

  const settingsLink =
    settings && canOpen(settings.href) ? (
      <Link
        aria-current={currentSettings ? "page" : undefined}
        aria-label={settingsName}
        className={clsx(
          ROW,
          "border-s-2 border-transparent aria-[current=page]:border-s-keyline aria-[current=page]:bg-default aria-[current=page]:font-semibold",
          folded && "justify-center px-0",
        )}
        data-testid="rail-settings"
        title={folded ? settingsName : undefined}
        to={settings.href}
      >
        <span className="text-muted">
          <Pictogram name="ui-sliders" size={20} />
        </span>
        {folded ? null : <span className="type-small truncate">{settingsName}</span>}
      </Link>
    ) : null;

  const account = me ? (
    <button
      aria-haspopup="dialog"
      aria-label={t("console.shell.accountOf", { name })}
      className={clsx(ROW, "py-1", folded && "justify-center px-0")}
      data-testid="account-trigger"
      title={folded ? name : undefined}
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT_EVENT, { detail: {} }))}
    >
      <StaffAvatar
        avatar={me.user.avatar}
        className="size-7"
        name={name}
        role={avatarRoleFor(me.consoleRole ?? "viewer")}
        seed={me.user.id}
        userId={me.user.id}
      />
      {folded ? null : (
        <span className="min-w-0 flex-1">
          <span className="block truncate type-small font-semibold">{name}</span>
          <span className="block truncate type-caption text-muted">
            {me.consoleRole
              ? t.dynamic(`console.shell.role.${me.consoleRole}`, roleLabel(me.consoleRole))
              : ""}
          </span>
        </span>
      )}
    </button>
  ) : null;

  return (
    <div className="flex flex-col gap-1">
      {settingsLink}
      {account}
      {folded ? null : <PoweredBy className="px-2" />}
    </div>
  );
}
