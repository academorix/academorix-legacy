import { Button, Kbd, Modal } from "@heroui/react";
import { isMac } from "@react-aria/utils";
import { lazy, Suspense, type ReactNode } from "react";

import { isDesktop } from "@/functions/desktop-env.function";
import { useT } from "@/components/i18n/i18n";

import { OPEN_PREFERENCES_EVENT } from "../events";
import { Notice } from "../notice";
import { useSingleKeyShortcuts } from "../preferences";

import type { CommandShortcut as CommandShortcutId } from "@academorix/domain";

import { sheetCommands, type SheetCommand } from "./command-registry";
import type { CommandShortcut } from "./registry";
import { ShortcutKbd } from "./shortcut-kbd";
import {
  DESKTOP_HANDLING,
  SHORTCUTS,
  shortcutLive,
  shortcutText,
  worksOnDesktop,
  type ShortcutId,
} from "./shortcuts";
import { useCommandRegistry } from "./use-command-registry";

/** The browser's full-screen key the sheet's foot names: the console leaves it alone. */
const BROWSER_FULL_SCREEN: CommandShortcut = { mod: true, shift: true, key: "F" };

/*
 * The console's keyboard shortcuts (spec 051 D7, 3D.17; UX backlog B5): a wide dialog, two columns,
 * grouped, each shortcut with its name and a one-line description. Keys come from the one shortcut
 * table (an alternative binding shows beside the main one). When the person turned single-key
 * shortcuts off (WCAG 2.1.4), a notice says so and each single-key one is marked "Off" in words.
 * The modules' commands (the command centre, search, the assistant, settings, register an athlete)
 * come from the command registry (ACA-2856), kept to what the person may use; the rest are the
 * console shell's own keys. The groups read as the board has them (ACA-3739): Anywhere, Go to,
 * Lists, Drawers; the foot says the browser's own keys are left alone.
 */

interface Row {
  id: string;
  /** Catalog key of the name. */
  label: string;
  /** Catalog key of the description. */
  hint: string;
  keys: ReactNode;
}

/** "Off", in words: a turned-off key is never told by its dimming alone. */
function OffTag() {
  const t = useT();
  return <span className="type-small text-muted">{t("console.shortcuts.offTag")}</span>;
}

/** One key of the sheet: always drawn; a single-key one that is turned off says so. */
function SheetKey({ shortcut }: { shortcut: CommandShortcut }) {
  const on = useSingleKeyShortcuts();
  if (shortcutLive(shortcut, on))
    return <ShortcutKbd always decorative={false} shortcut={shortcut} />;
  return (
    <span className="inline-flex items-center gap-1">
      <ShortcutKbd always decorative={false} className="opacity-60" shortcut={shortcut} />
      <OffTag />
    </span>
  );
}

const key = (id: ShortcutId, alt?: ShortcutId): ReactNode => (
  <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
    <SheetKey shortcut={SHORTCUTS[id]} />
    {alt ? <SheetKey shortcut={SHORTCUTS[alt]} /> : null}
  </span>
);

const plain = (name: "Enter" | "Escape"): ReactNode => (
  <ShortcutKbd always decorative={false} shortcut={{ key: name }} />
);

/** "G then a letter" is a single-key sequence: off with the others. */
function GoToKeys() {
  const on = useSingleKeyShortcuts();
  return (
    <span className="inline-flex items-center gap-1">
      <span
        className={
          on ? "inline-flex items-center gap-1" : "inline-flex items-center gap-1 opacity-60"
        }
      >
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
      {on ? null : <OffTag />}
    </span>
  );
}

const GO_TO: ReactNode = <GoToKeys />;

const row = (id: string, label: string, keys: ReactNode): Row => ({
  id,
  label,
  hint: `console.shortcuts.hint.${id}`,
  keys,
});

/** A command's alternative binding, shown beside the main one. */
const ALT: Partial<Record<CommandShortcutId, ShortcutId>> = { assistant: "assistantAlt" };

const commandRow = (c: SheetCommand): Row =>
  row(c.shortcut, c.labelKey, key(c.shortcut, ALT[c.shortcut]));

/** The groups that never change: lists and rows, drawers and dialogs. */
const FIXED_GROUPS: readonly { id: string; title: string; rows: readonly Row[] }[] = [
  {
    id: "lists",
    title: "console.helpShell.shortcuts.group.lists",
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
        <ShortcutKbd always decorative={false} shortcut={{ mod: true, key: "A" }} />,
      ),
    ],
  },
  {
    id: "dialogs",
    title: "console.helpShell.shortcuts.group.drawers",
    rows: [
      row("primary", "console.shortcuts.primary", key("primary")),
      row("close", "console.shortcuts.close", plain("Escape")),
    ],
  },
];

/** Groups in reading order; every label and hint is a catalog key. */
function sheetGroups(commands: readonly SheetCommand[]): typeof FIXED_GROUPS {
  const of = (group: SheetCommand["group"]) =>
    commands.filter((c) => c.group === group).map(commandRow);
  return [
    {
      id: "general",
      title: "console.helpShell.shortcuts.group.anywhere",
      rows: [
        ...of("general"),
        row("sidebar", "console.shortcuts.sidebar", key("sidebar", "sidebarAlt")),
        row("shortcuts", "console.shortcuts.help", key("shortcuts")),
        row("lock", "lock.shortcut", key("lock")),
      ],
    },
    {
      id: "navigation",
      title: "console.helpShell.shortcuts.group.goTo",
      rows: [row("goto", "console.shortcuts.goto", GO_TO), ...of("navigation")],
    },
    ...FIXED_GROUPS,
  ];
}

// The desktop app's own shortcuts, with their words, load only inside the app (the web build
// does not carry them).
const DesktopShortcuts = __DESKTOP__ ? lazy(() => import("./desktop-shortcuts")) : null;

/** In the desktop app: no row for a shortcut that does not work there. */
function groupsFor(desktop: boolean, groups: typeof FIXED_GROUPS): typeof FIXED_GROUPS {
  if (!desktop) return groups;
  const works = (id: string) => !(id in DESKTOP_HANDLING) || worksOnDesktop(id as ShortcutId);
  return groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => works(r.id)) }))
    .filter((g) => g.rows.length > 0);
}

export function ShortcutsSheet({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const singleKeyOn = useSingleKeyShortcuts();
  const registry = useCommandRegistry();
  const groups = groupsFor(
    isDesktop(),
    sheetGroups(sheetCommands(registry.map((c) => c.declaration))),
  );
  return (
    <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Modal.Container scroll="inside" size="lg">
        <Modal.Dialog className="sm:max-w-4xl" data-testid="shortcuts-sheet">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t("console.shortcuts.title")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            {singleKeyOn ? null : (
              <Notice
                actions={
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      onOpenChange(false);
                      window.dispatchEvent(new Event(OPEN_PREFERENCES_EVENT));
                    }}
                  >
                    {t("console.shortcuts.singleKeyOff.open")}
                  </Button>
                }
                className="mb-4"
                data-testid="shortcuts-single-key-off"
                kind="info"
                title={t("console.shortcuts.singleKeyOff.title")}
              >
                {t("console.shortcuts.singleKeyOff.body")}
              </Notice>
            )}
            {/* Two columns from the tablet width; groups stay whole (no split across columns). */}
            <div className="gap-x-10 md:columns-2">
              {groups.map((g) => (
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
              {DesktopShortcuts && isDesktop() ? (
                <Suspense fallback={null}>
                  <DesktopShortcuts />
                </Suspense>
              ) : null}
            </div>
            {/* The console never takes a browser's own keys (board "Panels", ACA-3739). */}
            <p
              className="type-small border-t border-separator pt-3 text-muted"
              data-testid="shortcuts-browser-keys"
            >
              {t("console.helpShell.shortcuts.browserKeys", {
                keys: shortcutText(BROWSER_FULL_SCREEN, isMac() ? "mac" : "other"),
              })}
            </p>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
