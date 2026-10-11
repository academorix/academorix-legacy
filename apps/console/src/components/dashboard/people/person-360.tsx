import { Sheet } from "@heroui-pro/react/sheet";
import { Tabs } from "@heroui/react";
import type { ReactNode } from "react";

import { CopyId } from "@/components/platform/copy-id";
import { useT } from "@/lib/i18n";

import { ResourceDrawer, type DrawerAction } from "../drawer";
import { InitialsAvatar } from "../ui";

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

export interface Person360Props {
  name: string;
  /** Round photo; initials when absent. */
  photoUrl?: string | null;
  initials: string;
  /** Wide banner; a brand-tinted gradient when absent. */
  coverUrl?: string | null;
  /** Lifecycle / eligibility / attention chips beside the name. */
  chips?: ReactNode;
  /** The ••• menu (a Dropdown). */
  actions?: ReactNode;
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
  /** `Tabs.Panel`s, one per tab. */
  children: ReactNode;
}

export function Person360({
  name,
  photoUrl,
  initials,
  coverUrl,
  chips,
  actions,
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
  children,
}: Person360Props) {
  const t = useT();
  return (
    <Tabs className="contents" selectedKey={tab} onSelectionChange={(k) => onTabChange(String(k))}>
      <ResourceDrawer
        backLabel={t("console.people360.back")}
        cancelLabel={cancelLabel ?? t("console.athletes.common.close")}
        closeLabel={t("console.athletes.common.close")}
        footerStart={footerStart}
        headerActions={actions}
        hero={
          <div>
            <div className="h-24 w-full overflow-hidden bg-gradient-to-br from-accent/25 via-surface-secondary to-surface">
              {coverUrl ? <img alt="" className="size-full object-cover" src={coverUrl} /> : null}
            </div>
            <div className="flex items-end gap-4 px-5 pb-3">
              {photoUrl ? (
                <img
                  alt=""
                  className="-mt-10 size-20 shrink-0 rounded-full border-4 border-background bg-surface object-cover"
                  src={photoUrl}
                />
              ) : (
                <InitialsAvatar
                  className="-mt-10 size-20 shrink-0 border-4 border-background text-xl"
                  text={initials}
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
          </div>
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
