import type { AuditTargetType } from "@academorix/audit";
import type { RecordType } from "@academorix/domain";
import type { ReactNode } from "react";

import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { DisplayId } from "@/components/platform/records/display-id";
import { useT } from "@/components/i18n/i18n";

import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";

export interface DetailSection {
  title: string;
  /** Label/value pairs, or free content. */
  fields?: readonly { label: string; value: ReactNode; wide?: boolean }[];
  content?: ReactNode;
}

/**
 * Read-only record drawer (lg, 760px; a bottom sheet below 900px): header, sections of
 * label/value pairs, and footer actions (edit, archive … — pass GatedButtons for writes
 * that haven't landed). Page-local: for a route-bound detail use RouteDrawer.
 *
 * `record` (spec 056 §14, §16) adds the record's display id with Copy ID / QR under the title
 * and its Activity (comments + history timeline) as the last section.
 */
export function ResourceDetail({
  isOpen,
  onOpenChange,
  title,
  subtitle,
  media,
  sections,
  actions,
  record,
  headerActions,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: ReactNode;
  media?: ReactNode;
  sections: readonly DetailSection[];
  actions?: ReactNode;
  record?: { type: RecordType; id: string; history?: AuditTargetType };
  /** Header controls beside close (a record pager). */
  headerActions?: ReactNode;
}) {
  const t = useT();
  const sub = media ? (
    <span className="flex items-center gap-2">
      {media}
      <span>{subtitle}</span>
    </span>
  ) : (
    subtitle
  );
  return (
    <OverlaySheet
      ariaLabel={title}
      isOpen={isOpen}
      size="lg"
      onOpenChange={(o) => !o && onOpenChange(false)}
    >
      <ResourceDrawer
        cancelLabel="Close"
        footerEnd={actions}
        headerActions={headerActions}
        subtitle={
          record ? (
            <span className="flex flex-wrap items-center gap-2">
              {sub}
              <DisplayId publicId={record.id} />
            </span>
          ) : (
            sub
          )
        }
        title={title}
      >
        <div className="space-y-6">
          {sections.map((s) => (
            <DrawerSection key={s.title} title={s.title}>
              {s.fields ? <DrawerFacts items={s.fields} /> : null}
              {s.content}
            </DrawerSection>
          ))}
          {record ? (
            <DrawerSection title={t("console.activity.title")}>
              <ActivityPanel
                id={record.id}
                type={record.type}
                {...(record.history ? { history: record.history } : {})}
              />
            </DrawerSection>
          ) : null}
        </div>
      </ResourceDrawer>
    </OverlaySheet>
  );
}
