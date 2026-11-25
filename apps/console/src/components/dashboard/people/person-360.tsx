import type { AvatarRole } from "@academorix/domain";
import { Sheet } from "@heroui-pro/react/sheet";
import { Ellipsis, type Pencil } from "@gravity-ui/icons";
import { Button, Description, Dropdown, Label, Tabs } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { ContextMenu, type ContextMenuSpec } from "@/components/platform/context-menu";
import { CopyId } from "@/components/platform/copy-id";
import { useT } from "@/lib/i18n";

import { ResourceDrawer, type DrawerAction } from "../drawer";
import { RoleAvatar } from "../role-avatar";
import { VerifiedPhotoMark } from "../staff-avatar";
import { person360ContextActions } from "./person-360-menu";

/*
 * People 360 — the one profile shell for Athlete, Guardian, Staff and Coach (spec 056 §13):
 *
 *   ← Back   [cover]                                   [•••] [×]
 *            (avatar)  Name  [status chips]
 *            ID · Role · Organisation
 *   tabs ─────────────────────────────────────────────────────────
 *   content (scrolls; the header and tabs never move)
 *   footer (secondary, primary)
 *
 * Role-specific modules are the tab panels the caller passes as children. The header has a
 * fixed height so loading a tab (or a status chip appearing) never shifts the summary.
 */

export interface PersonTab {
  id: string;
  label: string;
  badge?: number;
}

export interface Person360Action {
  id: string;
  label: string;
  icon: typeof Pencil;
  danger?: boolean;
  /** Why it is unavailable — shown under the label and disables the item. */
  blockedReason?: string;
}

/**
 * The ••• menu from a list of actions with icons. What is allowed comes from the server; a
 * blocked action stays visible with its reason. Renders nothing when the list is empty.
 */
export function Person360Actions({
  name,
  actions,
  onAction,
}: {
  name: string;
  actions: readonly Person360Action[];
  onAction: (id: string) => void;
}) {
  const t = useT();
  if (!actions.length) return null;
  const label = t("console.people360.actions", { name });
  return (
    <Dropdown>
      <Button
        isIconOnly
        aria-label={label}
        className="bg-background/70 backdrop-blur"
        size="sm"
        variant="ghost"
      >
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[240px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={label}
          disabledKeys={actions.filter((a) => a.blockedReason).map((a) => a.id)}
          onAction={(k) => onAction(String(k))}
        >
          {actions.map((a) => {
            const I = a.icon;
            return (
              <Dropdown.Item
                key={a.id}
                id={a.id}
                textValue={a.label}
                variant={a.danger ? "danger" : undefined}
              >
                <I aria-hidden className="size-4 shrink-0" />
                <div className="flex flex-col">
                  <Label>{a.label}</Label>
                  {a.blockedReason ? <Description>{a.blockedReason}</Description> : null}
                </div>
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

export interface Person360Props {
  name: string;
  /** Round photo; the branded role avatar when absent (ACA-503). */
  photoUrl?: string | null;
  /**
   * The photo is a staff member's approved official photo: draw the verified mark and name it
   * "<name>, official photo" (ui.md "Staff official photos"). Athletes and guardians pass nothing.
   */
  photoVerified?: boolean;
  avatarRole: AvatarRole;
  /** The person's stable public id: picks the default avatar's tint. Never a name. */
  avatarSeed?: string | null;
  /** The person's sport, for the default avatar's art. */
  avatarSportKey?: string | null;
  /** Wide banner; a brand-tinted gradient when absent. */
  coverUrl?: string | null;
  /** Lifecycle / eligibility / attention chips beside the name. */
  chips?: ReactNode;
  /**
   * The header actions: the ••• menu, and the same list on right-click / long-press of the
   * header (3D.17). Empty renders neither.
   */
  menu?: { actions: readonly Person360Action[]; onAction: (id: string) => void };
  /**
   * The same header actions from the action system (`recordMenu`): the `•••` menu and the
   * right-click list. When given it replaces `menu`.
   */
  recordMenu?: { node: ReactNode; context: ContextMenuSpec | null };
  /** Public id (copyable), role word and organisation — the "ID · Role · Org" line. */
  publicId: string;
  role: string;
  organization?: string | null;
  /** A second line of facts (age, team …). */
  facts?: ReactNode;
  tabs: readonly PersonTab[];
  tab: string;
  onTabChange: (id: string) => void;
  tabsLabel: string;
  primary?: DrawerAction;
  secondary?: readonly DrawerAction[];
  footerStart?: ReactNode;
  cancelLabel?: string;
  /** Previous / next through the list the drawer opened from (`RecordPagerControl`). */
  pager?: ReactNode;
  /** `Tabs.Panel`s, one per tab. */
  children: ReactNode;
}

export function Person360({
  name,
  photoUrl,
  photoVerified = false,
  avatarRole,
  avatarSeed,
  avatarSportKey,
  coverUrl,
  chips,
  menu,
  recordMenu,
  publicId,
  role,
  organization,
  facts,
  tabs,
  tab,
  onTabChange,
  tabsLabel,
  primary,
  secondary,
  footerStart,
  cancelLabel,
  pager,
  children,
}: Person360Props) {
  const t = useT();
  // A photo that fails to load (an expired link, a removed file) falls back to the character.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shownPhoto = photoUrl && photoUrl !== failedUrl ? photoUrl : null;
  const contextActions = menu ? person360ContextActions(menu.actions) : [];
  const headerMenu = (): ContextMenuSpec | null =>
    recordMenu
      ? recordMenu.context
      : menu && contextActions.length
        ? {
            label: t("console.people360.actions", { name }),
            actions: contextActions,
            onAction: menu.onAction,
          }
        : null;
  return (
    <Tabs className="contents" selectedKey={tab} onSelectionChange={(k) => onTabChange(String(k))}>
      <ResourceDrawer
        backLabel={t("console.people360.back")}
        cancelLabel={cancelLabel ?? t("console.athletes.common.close")}
        closeLabel={t("console.athletes.common.close")}
        footerStart={footerStart}
        headerActions={
          pager || menu || recordMenu ? (
            <>
              {pager}
              {recordMenu ? (
                recordMenu.node
              ) : menu ? (
                <Person360Actions actions={menu.actions} name={name} onAction={menu.onAction} />
              ) : null}
            </>
          ) : null
        }
        hero={
          <ContextMenu getMenu={headerMenu}>
            <div className="h-24 w-full overflow-hidden bg-gradient-to-br from-accent/25 via-surface-secondary to-surface">
              {coverUrl ? <img alt="" className="size-full object-cover" src={coverUrl} /> : null}
            </div>
            <div className="flex items-end gap-4 px-5 pb-3">
              {shownPhoto && photoVerified ? (
                <span
                  aria-label={t("staffPhoto.verifiedA11y", { name })}
                  className="relative -mt-10 inline-flex size-20 shrink-0"
                  data-testid="staff-photo"
                  role="img"
                >
                  <img
                    alt=""
                    className="size-full rounded-full border-4 border-background bg-surface object-cover"
                    src={shownPhoto}
                    onError={() => setFailedUrl(shownPhoto)}
                  />
                  <VerifiedPhotoMark size="lg" />
                </span>
              ) : shownPhoto ? (
                <img
                  alt=""
                  className="-mt-10 size-20 shrink-0 rounded-full border-4 border-background bg-surface object-cover"
                  src={shownPhoto}
                  onError={() => setFailedUrl(shownPhoto)}
                />
              ) : (
                <RoleAvatar
                  className="-mt-10 size-20"
                  name={name}
                  role={avatarRole}
                  seed={avatarSeed}
                  sportKey={avatarSportKey}
                />
              )}
              <div className="min-w-0 flex-1 pt-2">
                <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
                  <Sheet.Heading className="type-h3 truncate">{name}</Sheet.Heading>
                  <span className="flex flex-wrap items-center gap-1.5">{chips}</span>
                </div>
                <p className="type-small mt-0.5 flex min-h-6 flex-wrap items-center gap-x-2 text-muted">
                  <CopyId id={publicId} />
                  <span aria-hidden>·</span>
                  <span>{role}</span>
                  {organization ? (
                    <>
                      <span aria-hidden>·</span>
                      <span>{organization}</span>
                    </>
                  ) : null}
                </p>
                {facts ? <div className="type-small min-h-5 text-muted">{facts}</div> : null}
              </div>
            </div>
          </ContextMenu>
        }
        primary={primary}
        secondary={secondary}
        title={name}
        toolbar={
          <div className="-mx-1 overflow-x-auto px-1">
            <Tabs.ListContainer>
              <Tabs.List aria-label={tabsLabel} className="w-max">
                {tabs.map((x) => (
                  <Tabs.Tab key={x.id} className="whitespace-nowrap" id={x.id}>
                    {x.label}
                    {x.badge ? (
                      <span className="ms-1 tabular-nums text-muted">{x.badge}</span>
                    ) : null}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </Tabs.ListContainer>
          </div>
        }
      >
        {children}
      </ResourceDrawer>
    </Tabs>
  );
}
