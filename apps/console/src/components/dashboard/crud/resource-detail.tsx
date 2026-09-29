import type { ReactNode } from "react";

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
 */
export function ResourceDetail({
  isOpen,
  onOpenChange,
  title,
  subtitle,
  media,
  sections,
  actions,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: ReactNode;
  media?: ReactNode;
  sections: readonly DetailSection[];
  actions?: ReactNode;
}) {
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
        subtitle={
          media ? (
            <span className="flex items-center gap-2">
              {media}
              <span>{subtitle}</span>
            </span>
          ) : (
            subtitle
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
        </div>
      </ResourceDrawer>
    </OverlaySheet>
  );
}
