import { Copy, Ellipsis, type Pencil } from "@gravity-ui/icons";
import { Button, Description, Dropdown, Label, Tabs } from "@heroui/react";
import type { ReactNode } from "react";

import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { ResourceDrawer } from "../drawer";
import { InitialsAvatar } from "../ui";

/*
 * People 360 — the one profile shell for athletes, guardians, staff and coaches (spec 056 §13):
 *
 *   [avatar] Name                         [•••] [×]
 *            ID · Role · Organization  ⧉
 *            [status] [chips …]
 *   Overview · Documents · Activity · …   (URL-synced tabs, scroll on narrow screens)
 *   content
 *   footer (the drawer's own)
 *
 * The caller owns the data, the tab state and the panels (`<Tabs.Panel id>` children); the shell
 * owns the layout, so the summary never shifts between tabs. The ••• menu lists the record's
 * actions with icons; what is allowed comes from the server, never decided here.
 */

export interface Person360Tab<T extends string> {
  id: T;
  label: string;
  /** A count beside the label (alerts, items). */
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

export function Person360<T extends string>({
  name,
  photoUrl,
  initials,
  displayId,
  role,
  organization,
  meta,
  actions = [],
  onAction,
  tabs,
  tab,
  onTabChange,
  children,
  footerEnd,
}: {
  name: string;
  photoUrl?: string | null;
  initials: string;
  /** The public id shown with Copy ID. */
  displayId: string;
  role?: string | null;
  organization?: string | null;
  /** Status and summary chips under the name. */
  meta?: ReactNode;
  actions?: readonly Person360Action[];
  onAction?: (id: string) => void;
  tabs: readonly Person360Tab<T>[];
  tab: T;
  onTabChange: (tab: T) => void;
  /** `<Tabs.Panel id>` per tab. */
  children: ReactNode;
  footerEnd?: ReactNode;
}) {
  const t = useT();
  const line = [displayId, role, organization].filter(Boolean).join(" · ");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(displayId);
      notify.success(t("console.people360.copied"));
    } catch {
      notify.danger(t("console.people360.copyFailed"));
    }
  };
  return (
    <Tabs
      className="contents"
      selectedKey={tab}
      onSelectionChange={(k) => onTabChange(String(k) as T)}
    >
      <ResourceDrawer
        cancelLabel={t("console.people360.close")}
        footerEnd={footerEnd}
        headerActions={
          actions.length ? (
            <Dropdown>
              <Button
                isIconOnly
                aria-label={t("console.people360.actions", { name })}
                size="sm"
                variant="ghost"
              >
                <Ellipsis aria-hidden className="size-4" />
              </Button>
              <Dropdown.Popover className="min-w-[240px]" placement="bottom end">
                <Dropdown.Menu
                  aria-label={t("console.people360.actions", { name })}
                  disabledKeys={actions.filter((a) => a.blockedReason).map((a) => a.id)}
                  onAction={(k) => onAction?.(String(k))}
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
          ) : null
        }
        meta={meta}
        subtitle={
          <span className="mt-1 flex min-w-0 items-center gap-3">
            {photoUrl ? (
              <img alt="" className="size-12 shrink-0 rounded-full object-cover" src={photoUrl} />
            ) : (
              <InitialsAvatar className="size-12 shrink-0 text-sm" text={initials} />
            )}
            <span className="flex min-w-0 items-center gap-1">
              <span className="type-small truncate">
                <bdi dir="auto">{line}</bdi>
              </span>
              <Button
                isIconOnly
                aria-label={t("console.people360.copyId", { id: displayId })}
                className="shrink-0"
                size="sm"
                variant="ghost"
                onPress={() => void copy()}
              >
                <Copy aria-hidden className="size-3.5" />
              </Button>
            </span>
          </span>
        }
        title={name}
        toolbar={
          <div className="-mx-1 overflow-x-auto px-1">
            <Tabs.ListContainer>
              <Tabs.List aria-label={t("console.people360.sections", { name })} className="w-max">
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
