import { LayoutColumns3 } from "@gravity-ui/icons";
import { Button, Popover, Spinner } from "@heroui/react";
import { lazy, Suspense, useState, type ComponentProps } from "react";

import { useT } from "@/components/i18n/i18n";
import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";

/** One column as the customizer sees it, in the table's current order. */
export interface CustomizableColumn {
  id: string;
  /** The shown title (the personal rename, else the declared header). */
  label: string;
  /** The declared header, shown as the placeholder when renaming. */
  defaultLabel: string;
  visible: boolean;
  /** The primary column can't be hidden. */
  locked: boolean;
  renamable: boolean;
  /** The personal rename as typed ("" when there is none). */
  name: string;
  /** Pinned to the start edge (desktop grid only). */
  pinned?: boolean;
}

/**
 * The console's one column customizer (spec 056 §8): show / hide, drag to reorder (dnd-kit,
 * pointer and keyboard), rename where the column allows it, and reset. Pure presentation — the
 * table owns the state and persists it through `table-memory`.
 *
 * Desktop: Popover. Phone: bottom sheet (below 640px).
 */
export function ColumnCustomizer({
  columns,
  isCustomized,
  onToggle,
  onReorder,
  onRename,
  onReset,
  onPin,
}: {
  columns: readonly CustomizableColumn[];
  isCustomized: boolean;
  onToggle: (id: string) => void;
  onReorder: (id: string, overId: string) => void;
  /** An empty label restores the declared header. */
  onRename: (id: string, label: string) => void;
  onReset: () => void;
  /** Pin / unpin a column; absent where pinning has no meaning (the phone card list). */
  onPin?: (id: string) => void;
}) {
  const t = useT();
  const phone = useMediaQuery("(max-width: 639px)");
  const [isOpen, setIsOpen] = useState(false);

  if (phone) {
    return (
      <>
        <Button
          isIconOnly
          aria-label={t("console.table.customizeColumns")}
          size="sm"
          variant="ghost"
          onPress={() => setIsOpen(true)}
        >
          <LayoutColumns3 aria-hidden className="size-4" />
        </Button>
        <OverlaySheet
          ariaLabel={t("console.table.customizeColumns")}
          isOpen={isOpen}
          size="md"
          onOpenChange={setIsOpen}
        >
          <ResourceDrawer
            hideCancel
            primary={{ label: t("console.prefs.done"), onPress: () => setIsOpen(false) }}
            title={t("console.table.customizeColumns")}
          >
            <ColumnCustomizerPanel
              columns={columns}
              isCustomized={isCustomized}
              onReorder={onReorder}
              onRename={onRename}
              onPin={onPin}
              onReset={onReset}
              onToggle={onToggle}
            />
          </ResourceDrawer>
        </OverlaySheet>
      </>
    );
  }

  return (
    <Popover>
      <Button isIconOnly aria-label={t("console.table.customizeColumns")} size="sm" variant="ghost">
        <LayoutColumns3 aria-hidden className="size-4" />
      </Button>
      <Popover.Content className="w-80 max-w-[calc(100vw-2rem)]" placement="bottom end">
        <Popover.Dialog aria-label={t("console.table.customizeColumns")} className="space-y-3">
          <ColumnCustomizerPanel
            columns={columns}
            isCustomized={isCustomized}
            onReorder={onReorder}
            onRename={onRename}
            onPin={onPin}
            onReset={onReset}
            onToggle={onToggle}
          />
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

// dnd-kit stays out of the first load: the panel (and the drag library) loads on first open.
const LazyPanel = lazy(() =>
  import("./column-customizer-panel").then((m) => ({ default: m.ColumnCustomizerPanel })),
);

function ColumnCustomizerPanel(props: ComponentProps<typeof LazyPanel>) {
  return (
    <Suspense fallback={<Spinner className="mx-auto my-4 block" size="sm" />}>
      <LazyPanel {...props} />
    </Suspense>
  );
}
