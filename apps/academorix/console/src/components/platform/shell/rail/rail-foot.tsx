import { avatarRoleFor, fullName } from "@academorix/domain";
import { fromDomainRole, ACADEMORIX_ROLES } from "@academorix/iam";
import { ChevronsExpandVertical } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";
import { clsx } from "clsx";
import { lazy, Suspense, useCallback, useState } from "react";

import { PoweredBy } from "@/components/appearance/powered-by";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { useMediaQuery } from "@/components/dashboard/crud";
import { PHONE_QUERY } from "@/components/dashboard/drawer";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { useAccountEvents } from "#components/platform/settings-window/account-events";
import { PhoneSheet } from "../phone-sheet";
import { SetupGuideButton } from "../setup-guide";

/*
 * The rail foot: the account button with the person's avatar, and "Powered by Academorix" (shown under
 * an academy brand). The account button opens the account menu (R1-06), above it: identity, Your
 * settings, Academy settings, theme, language, Help and the rest. Settings is not a rail entry any more
 * (ui.md 5e: one window over the page, never a section on the rail). Folded, the foot is the one icon.
 */

// Loads on first open: it reads the settings registry, the theme and the install and push helpers.
const AccountMenuBody = lazy(() => import("#components/platform/settings-window/account-menu"));

const roleLabel = (role: string) => {
  const key = fromDomainRole(role);
  return key ? ACADEMORIX_ROLES[key].label : role;
};

// The board's `.who`: a 32 px avatar, 10 px gap, a 7% wash on hover.
const ROW =
  "flex min-h-11 w-full items-center gap-2.5 rounded-control px-2 text-start hover:bg-foreground/[0.07] focus-visible:outline-2 focus-visible:outline-focus md:min-h-10";

/** The account menu as a phone sheet (R1-15): three rest points, opened half way, the body scrolls. */
export function AccountSheet({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <PhoneSheet
      ariaLabel={t("console.shell.account")}
      isOpen={isOpen}
      testId="account-sheet"
      onOpenChange={onOpenChange}
    >
      <Suspense fallback={<div className="h-40 w-full" />}>
        <AccountMenuBody onClose={() => onOpenChange(false)} />
      </Suspense>
    </PhoneSheet>
  );
}

export function RailFoot({ folded }: { folded: boolean; currentSettings?: boolean }) {
  const t = useT();
  const { me } = useConsoleSession();
  const name = me ? fullName(me.user) : "";
  const [open, setOpen] = useState(false);
  const openMenu = useCallback(() => setOpen(true), []);
  useAccountEvents(openMenu);

  const phone = useMediaQuery(PHONE_QUERY);
  const account = me ? (
    phone ? (
      <>
        <Button
          aria-label={t("console.shell.accountOf", { name })}
          className={clsx(ROW, "h-auto justify-start py-1")}
          data-testid="account-trigger"
          variant="ghost"
          onPress={openMenu}
        >
          <StaffAvatar
            avatar={me.user.avatar}
            className="size-8"
            name={name}
            role={avatarRoleFor(me.consoleRole ?? "viewer")}
            seed={me.user.id}
            userId={me.user.id}
          />
          <span className="block min-w-0 flex-1 truncate text-start type-small font-semibold">
            {name}
          </span>
          <ChevronsExpandVertical aria-hidden className="size-3.5 shrink-0 text-muted" />
        </Button>
        <AccountSheet isOpen={open} onOpenChange={setOpen} />
      </>
    ) : (
      <Popover isOpen={open} onOpenChange={setOpen}>
        <Button
          aria-label={t("console.shell.accountOf", { name })}
          className={clsx(ROW, "h-auto justify-start py-1", folded && "justify-center px-0")}
          data-testid="account-trigger"
          variant="ghost"
        >
          <StaffAvatar
            avatar={me.user.avatar}
            className="size-8"
            name={name}
            role={avatarRoleFor(me.consoleRole ?? "viewer")}
            seed={me.user.id}
            userId={me.user.id}
          />
          {folded ? null : (
            <>
              <span className="min-w-0 flex-1 text-start">
                <span className="block truncate type-small font-semibold">{name}</span>
                <span className="block truncate text-[12.5px] leading-4 text-muted">
                  {me.consoleRole
                    ? t.dynamic(`console.shell.role.${me.consoleRole}`, roleLabel(me.consoleRole))
                    : ""}
                </span>
              </span>
              <ChevronsExpandVertical aria-hidden className="size-3.5 shrink-0 text-muted" />
            </>
          )}
        </Button>
        <Popover.Content
          className="glass is-floating max-h-[80dvh] overflow-y-auto border"
          placement="top start"
        >
          <Popover.Dialog aria-label={t("console.shell.account")} className="p-0">
            <Suspense fallback={<div className="h-40 w-72" />}>
              <AccountMenuBody onClose={() => setOpen(false)} />
            </Suspense>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    )
  ) : null;

  return (
    // The foot closes the nav list with a rule (the board's `.rail-foot`): it runs edge to edge (the
    // footer slot is inset 6 px), 14 px in, 12 px above and below, 10 px between. Set-up or Powered by
    // first, then the person. Folded, it stays the one icon.
    <div
      className={clsx(
        "flex flex-col",
        folded ? "gap-1" : "-mx-1.5 -mb-2 gap-2.5 border-t border-separator px-3.5 py-3",
      )}
    >
      <SetupGuideButton folded={folded} />
      {folded ? null : <PoweredBy className="px-2" />}
      {account}
    </div>
  );
}
