import type { ActivityItem } from "@academorix/oversight-api";
import { ArrowRight } from "@gravity-ui/icons";
import { ListBox } from "@heroui/react";

import {
  useAcademyLine,
  useAcademySideContext,
} from "@/components/academy-side-kit/academy-side-kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { PageHeader } from "@/components/kit-console/page-header";
import { Panel } from "@/components/kit/kit";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The academy's side, home (design canvas, boards AcInspectionVisit and AcBadge: the Activity
 * panel): what needs the academy and what happened, each one a link to its page.
 */

/** Where an activity item opens: the page, and the record when it names one. */
export function targetHref(target: ActivityItem["target"]): string {
  const base = `/academy-side/${target.page}`;
  if (!target.id) return base;
  return target.page === "findings" || target.page === "requests"
    ? `${base}/${target.id}`
    : `${base}?open=${target.id}`;
}

function ActivityList({
  items,
  empty,
  label,
}: {
  items: readonly ActivityItem[];
  empty: string;
  label: string;
}) {
  const line = useAcademyLine();
  const { date } = useFmt();
  const { td } = useI18n();
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ListBox aria-label={label} className="flex flex-col gap-1" selectionMode="none">
      {items.map((item) => (
        <ListBox.Item
          key={item.id}
          className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start"
          href={targetHref(item.target)}
          id={item.id}
          textValue={line(item.line)}
        >
          <span className="min-w-0">
            <span className="block text-sm font-medium">{line(item.line)}</span>
            <span className="block text-xs text-muted">
              {td(`oversight.academySide.nav.${item.target.page}`, "")} · {date(item.on)}
              {item.time ? ` · ${item.time}` : ""}
            </span>
          </span>
          <ArrowRight aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
        </ListBox.Item>
      ))}
    </ListBox>
  );
}

export function AcademySideHomeScreen() {
  const { t, text } = useI18n();
  const side = useAcademySideContext();
  const { needsYou, updates } = side.activity;
  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.academySide.home.description", {
          authority: side.authority.shortName,
        })}
        title={text(side.academy.name)}
      />
      {needsYou.length === 0 && updates.length === 0 ? (
        <EmptyState
          title={t("oversight.academySide.home.empty.title")}
          why={t("oversight.academySide.home.empty.why")}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel
            aside={<span className="text-sm text-muted">{needsYou.length}</span>}
            title={t("oversight.academySide.home.needsYou")}
          >
            <ActivityList
              empty={t("oversight.academySide.home.nothing")}
              items={needsYou}
              label={t("oversight.academySide.home.needsYou")}
            />
          </Panel>
          <Panel title={t("oversight.academySide.home.updates")}>
            <ActivityList
              empty={t("oversight.academySide.home.nothing")}
              items={updates}
              label={t("oversight.academySide.home.updates")}
            />
          </Panel>
        </div>
      )}
    </div>
  );
}
