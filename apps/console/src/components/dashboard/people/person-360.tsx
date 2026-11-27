import type { AvatarRole } from "@academorix/domain";
import { Sheet } from "@heroui-pro/react/sheet";
import { Ellipsis, type Pencil } from "@gravity-ui/icons";
import { Button, Description, Dropdown, Label, Tabs } from "@heroui/react";
import { PersonAvatar } from "@academorix/ui/web";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";

import { ContextMenu, type ContextMenuSpec } from "@/components/platform/context-menu";
import { CopyId } from "@/components/platform/copy-id";
import { useT } from "@/lib/i18n";

import { type DrawerAction, ResourceDrawer, useOptionalOverlayLayer } from "../drawer";
import { pickedFace, personKindOf } from "../person-face";
import { VerifiedPhotoMark } from "../staff-avatar";
import { person360ContextActions } from "./person-360-menu";

/*
 * People 360 — the one profile shell for Athlete, Guardian, Staff and Coach (spec 056 §13).
 *
 * Drawn as a page (the board's record header, "RecordAthlete"): no cover band, the 72px
 * character, the italic title, one chips-and-facts row, and the actions on the end side —
 * "n of N" with previous / next, then Message guardians, Edit and •••.
 *
 *   (avatar)  NAME                                      3 of 148 ‹ ›
 *             [team] [status] [status]  facts line      [Message] [Edit] [•••]
 *   tabs ─────────────────────────────────────────────────────────
 *
 * Drawn in a drawer: the same row under a cover band, with Back, the actions and Close floating
 * over the band's corners. The header has a fixed height so loading a tab (or a status chip
 * appearing) never shifts the summary. Role-specific modules are the tab panels the caller
 * passes as children.
 */

/** The header actions an athlete's record lifts out of the ••• menu, in order (the board). */
const ATHLETE_QUICK_ACTIONS = ["message", "edit"] as const;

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
  /** The person's sport (kept for callers; the cast character wears the plain kit). */
  avatarSportKey?: string | null;
  /** The person's stored avatar: a library character they picked shows instead of the default. */
  storedAvatar?: unknown;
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
  /**
   * Public id (copyable), role word and organisation. An athlete's and a guardian's header draws
   * none of them (their display id is a chip, the raw id lives in the ••• menu); other roles keep
   * the "ID · Role" line so Copy ID stays on the header. The role word names the header to
   * assistive technology.
   */
  publicId: string;
  role: string;
  organization?: string | null;
  /** Muted facts after the chips (age, venue, joined …). */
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
  storedAvatar,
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
  const layer = useOptionalOverlayLayer();
  const page = layer?.presentation === "page";
  const size = page ? "size-[72px]" : "-mt-10 size-20";
  const showIdLine = avatarRole !== "athlete" && avatarRole !== "guardian";
  const menuNode = recordMenu ? (
    recordMenu.node
  ) : menu ? (
    <Person360Actions actions={menu.actions} name={name} onAction={menu.onAction} />
  ) : null;
  // An athlete's Message guardians and Edit are lifted out of the ••• menu into the header
  // (the board): the same actions, run by the same runner, still listed in the menu.
  const quick =
    page && avatarRole === "athlete" && recordMenu?.context
      ? ATHLETE_QUICK_ACTIONS.flatMap((id) => {
          const a = recordMenu.context?.actions.find((x) => x.id === id && !x.disabledReason);
          return a ? [a] : [];
        })
      : [];
  const actionRow =
    quick.length || menuNode ? (
      <div className="flex items-center gap-2">
        {quick.map((a, i) => (
          <Button
            key={a.id}
            size="sm"
            variant={i === 0 ? "primary" : "outline"}
            onPress={() => recordMenu?.context?.onAction(a.id)}
          >
            {a.label}
          </Button>
        ))}
        {menuNode}
      </div>
    ) : null;
  const avatar =
    shownPhoto && photoVerified ? (
      <span
        aria-label={t("staffPhoto.verifiedA11y", { name })}
        className={clsx("relative inline-flex shrink-0", size)}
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
        className={clsx(
          "shrink-0 rounded-full border-4 border-background bg-surface object-cover",
          size,
        )}
        src={shownPhoto}
        onError={() => setFailedUrl(shownPhoto)}
      />
    ) : (
      // A person never gets an initials tile (CTO, 27 Nov): their picked or default cast character.
      <PersonAvatar
        {...pickedFace(storedAvatar, 128)}
        className={clsx("shrink-0 border-4 border-background", size)}
        kind={personKindOf(avatarRole)}
        name={name}
        publicId={avatarSeed ?? ""}
        size="auto"
      />
    );
  return (
    <Tabs className="contents" selectedKey={tab} onSelectionChange={(k) => onTabChange(String(k))}>
      <ResourceDrawer
        backLabel={t("console.people360.back")}
        cancelLabel={cancelLabel ?? t("console.athletes.common.close")}
        closeLabel={t("console.athletes.common.close")}
        footerStart={footerStart}
        // Drawn as a page the actions sit in the header row itself (the board); in a drawer they
        // float over the cover's corner, beside Close.
        headerActions={
          page ? null : pager || menu || recordMenu ? (
            <>
              {pager}
              {menuNode}
            </>
          ) : null
        }
        hero={
          <ContextMenu getMenu={headerMenu}>
            {page && !coverUrl ? null : (
              <div className="h-24 w-full overflow-hidden bg-gradient-to-br from-accent/25 via-surface-secondary to-surface">
                {coverUrl ? <img alt="" className="size-full object-cover" src={coverUrl} /> : null}
              </div>
            )}
            <div
              className={
                page
                  ? "flex flex-wrap items-start gap-4 px-5 py-4"
                  : "flex items-end gap-4 px-5 pb-3"
              }
            >
              {avatar}
              <div className={clsx("min-w-0 flex-1", page ? "flex flex-col gap-2 pt-1.5" : "pt-2")}>
                <Sheet.Heading
                  className={
                    page
                      ? "type-title truncate text-[28px] leading-none italic"
                      : "type-h3 truncate"
                  }
                >
                  {name}
                </Sheet.Heading>
                <div className="flex min-h-6 flex-wrap items-center gap-1.5">
                  {chips}
                  {facts ? <span className="type-small ms-1.5 text-muted">{facts}</span> : null}
                </div>
                {showIdLine ? (
                  <p className="type-small flex min-h-6 flex-wrap items-center gap-x-2 text-muted">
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
                ) : (
                  <span className="sr-only">
                    {organization ? `${role} · ${organization}` : role}
                  </span>
                )}
              </div>
              {page && (pager || actionRow) ? (
                <div className="flex flex-col items-end gap-2">
                  {pager}
                  {actionRow}
                </div>
              ) : null}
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
