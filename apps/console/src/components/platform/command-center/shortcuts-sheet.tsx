import { Kbd, Modal } from "@heroui/react";
import { isMac } from "@react-aria/utils";
import type { ReactNode } from "react";

import { isDesktop } from "@/lib/desktop-env";
import { useT } from "@/lib/i18n";

import { ShortcutKbd } from "./shortcut-kbd";
import {
  DESKTOP_HANDLING,
  DESKTOP_SHORTCUTS,
  SHORTCUTS,
  worksOnDesktop,
  type DesktopShortcutId,
  type ShortcutId,
} from "./shortcuts";

/*
 * The console's keyboard shortcuts (spec 051 D7, 3D.17; UX backlog B5): a wide dialog, two columns,
 * grouped, each shortcut with its name and a one-line description. Keys come from the one shortcut
 * table (an alternative binding shows beside the main one).
 */

interface Row {
  id: string;
  /** Catalog key of the name. */
  label: string;
  /** Catalog key of the description. */
  hint: string;
  keys: ReactNode;
}

const key = (id: ShortcutId, alt?: ShortcutId): ReactNode => (
  <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
    <ShortcutKbd shortcut={SHORTCUTS[id]} />
    {alt ? <ShortcutKbd shortcut={SHORTCUTS[alt]} /> : null}
  </span>
);

const plain = (name: "Enter" | "Escape"): ReactNode => <ShortcutKbd shortcut={{ key: name }} />;

const GO_TO: ReactNode = (
  <span className="inline-flex items-center gap-1">
    <Kbd>
      <Kbd.Content>G</Kbd.Content>
    </Kbd>
    <span aria-hidden className="text-muted">
      +
    </span>
    <Kbd>
      <Kbd.Content>O T A S F R</Kbd.Content>
    </Kbd>
  </span>
);

const row = (id: string, label: string, keys: ReactNode): Row => ({
  id,
  label,
  hint: `console.shortcuts.hint.${id}`,
  keys,
});

/** Groups in reading order; every label and hint is a catalog key. */
const GROUPS: readonly { id: string; title: string; rows: readonly Row[] }[] = [
  {
    id: "general",
    title: "console.shortcuts.group.general",
    rows: [
      row("palette", "console.shortcuts.palette", key("palette")),
      row("quickSearch", "console.shortcuts.search", key("quickSearch")),
      row("assistant", "console.shortcuts.assistant", key("assistant", "assistantAlt")),
      row("sidebar", "console.shortcuts.sidebar", key("sidebar", "sidebarAlt")),
      row("preferences", "console.shortcuts.preferences", key("preferences")),
      row("shortcuts", "console.shortcuts.help", key("shortcuts")),
    ],
  },
  {
    id: "navigation",
    title: "console.shortcuts.group.navigation",
    rows: [
      row("goto", "console.shortcuts.goto", GO_TO),
      row("create", "console.shortcuts.create", key("create")),
    ],
  },
  {
    id: "lists",
    title: "console.shortcuts.group.lists",
    rows: [
      row("pageCreate", "console.shortcuts.pageCreate", key("pageCreate")),
      row("pageImport", "console.shortcuts.pageImport", key("pageImport")),
      row("pageExport", "console.shortcuts.pageExport", key("pageExport")),
      row("addFilter", "console.shortcuts.addFilter", key("addFilter")),
      row("nextView", "console.shortcuts.nextView", key("nextView")),
      row("rowNext", "console.shortcuts.rowNext", key("rowNext")),
      row("rowPrev", "console.shortcuts.rowPrev", key("rowPrev")),
      row("rowSelect", "console.shortcuts.rowSelect", key("rowSelect")),
      row("rowOpen", "console.shortcuts.rowOpen", plain("Enter")),
      row(
        "selectAll",
        "console.shortcuts.selectAll",
        <ShortcutKbd shortcut={{ mod: true, key: "A" }} />,
      ),
    ],
  },
  {
    id: "dialogs",
    title: "console.shortcuts.group.dialogs",
    rows: [
      row("primary", "console.shortcuts.primary", key("primary")),
      row("close", "console.shortcuts.close", plain("Escape")),
    ],
  },
];

const desktopKey = (id: DesktopShortcutId): ReactNode => (
  <ShortcutKbd shortcut={DESKTOP_SHORTCUTS[id]} />
);

/**
 * The desktop app's own shortcuts (the native menu runs them), listed only inside the app. Full
 * screen is the operating system's key: ⌃⌘F on macOS, F11 elsewhere.
 */
const desktopGroup = (): (typeof GROUPS)[number] => ({
  id: "desktop",
  title: "console.shortcuts.desktopGroup",
  rows: [
    row("scheduleWindow", "console.desktop.menu.scheduleWindow", desktopKey("scheduleWindow")),
    row("reload", "console.desktop.menu.reload", desktopKey("reload")),
    row("actualSize", "console.desktop.menu.actualSize", desktopKey("actualSize")),
    row("zoomIn", "console.desktop.menu.zoomIn", desktopKey("zoomIn")),
    row("zoomOut", "console.desktop.menu.zoomOut", desktopKey("zoomOut")),
    row(
      "fullScreen",
      "console.desktop.menu.fullScreen",
      <ShortcutKbd shortcut={isMac() ? { ctrl: true, mod: true, key: "F" } : { key: "F11" }} />,
    ),
  ],
});

/** In the desktop app: its own group, and no row for a shortcut that does not work there. */
function groupsFor(desktop: boolean): typeof GROUPS {
  if (!desktop) return GROUPS;
  const works = (id: string) => !(id in DESKTOP_HANDLING) || worksOnDesktop(id as ShortcutId);
  return [
    ...GROUPS.map((g) => ({ ...g, rows: g.rows.filter((r) => works(r.id)) })).filter(
      (g) => g.rows.length > 0,
    ),
    desktopGroup(),
  ];
}

export function ShortcutsSheet({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-4xl" data-testid="shortcuts-sheet">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t("console.shortcuts.title")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            {/* Two columns from the tablet width; groups stay whole (no split across columns). */}
            <div className="gap-x-10 md:columns-2">
              {groupsFor(isDesktop()).map((g) => (
                <section
                  key={g.id}
                  aria-labelledby={`shortcut-group-${g.id}`}
                  className="mb-6 break-inside-avoid"
                >
                  <h3 className="type-label mb-1 text-muted" id={`shortcut-group-${g.id}`}>
                    {t.dynamic(g.title, g.id)}
                  </h3>
                  <dl className="divide-y divide-separator">
                    {g.rows.map((r) => (
                      <div key={r.id} className="flex items-start justify-between gap-4 py-2.5">
                        <div className="min-w-0">
                          <dt className="type-small">{t.dynamic(r.label, r.id)}</dt>
                          <dd className="type-small text-muted">{t.dynamic(r.hint, "")}</dd>
                        </div>
                        <div className="bidi-ltr shrink-0">{r.keys}</div>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
