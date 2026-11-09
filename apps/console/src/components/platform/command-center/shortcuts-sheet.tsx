import { Kbd, Modal } from "@heroui/react";

import { useT } from "@/lib/i18n";

import { ShortcutKbd } from "./shortcut-kbd";
import { SHORTCUTS, type ShortcutId } from "./shortcuts";

/** Sheet rows, in order; each key comes from the one shortcut table. */
const ROWS = [
  ["palette", "console.shortcuts.palette"],
  ["quickSearch", "console.shortcuts.search"],
  ["create", "console.shortcuts.create"],
  ["assistant", "console.shortcuts.assistant"],
  ["sidebar", "console.shortcuts.sidebar"],
  ["preferences", "console.shortcuts.preferences"],
  ["primary", "console.shortcuts.primary"],
  ["pageCreate", "console.shortcuts.pageCreate"],
  ["pageImport", "console.shortcuts.pageImport"],
  ["pageExport", "console.shortcuts.pageExport"],
  ["addFilter", "console.shortcuts.addFilter"],
  ["nextView", "console.shortcuts.nextView"],
  ["rowNext", "console.shortcuts.rowNext"],
  ["rowPrev", "console.shortcuts.rowPrev"],
  ["rowSelect", "console.shortcuts.rowSelect"],
  ["sidebarAlt", "console.shortcuts.sidebar"],
  ["assistantAlt", "console.shortcuts.assistant"],
  ["shortcuts", "console.shortcuts.help"],
] as const satisfies readonly (readonly [ShortcutId, string])[];

/** The console's keyboard shortcuts (spec 051 D7, 3D.17), drawn for this platform. */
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
      <Modal.Container size="sm">
        <Modal.Dialog data-testid="shortcuts-sheet">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t("console.shortcuts.title")}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <dl className="divide-y divide-separator">
              {ROWS.map(([id, text]) => (
                <div key={id} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="type-small">{t(text)}</dt>
                  <dd className="bidi-ltr shrink-0">
                    <ShortcutKbd shortcut={SHORTCUTS[id]} />
                  </dd>
                </div>
              ))}
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="type-small">{t("console.shortcuts.goto")}</dt>
                <dd className="bidi-ltr inline-flex shrink-0 items-center gap-1">
                  <Kbd>
                    <Kbd.Content>G</Kbd.Content>
                  </Kbd>
                  <span aria-hidden className="text-muted">
                    +
                  </span>
                  <Kbd>
                    <Kbd.Content>O T A S F R</Kbd.Content>
                  </Kbd>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="type-small">{t("console.shortcuts.rowOpen")}</dt>
                <dd className="bidi-ltr shrink-0">
                  <Kbd>
                    <Kbd.Abbr keyValue="enter" />
                  </Kbd>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="type-small">{t("console.shortcuts.selectAll")}</dt>
                <dd className="bidi-ltr shrink-0">
                  <ShortcutKbd shortcut={{ mod: true, key: "A" }} />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="type-small">{t("console.shortcuts.close")}</dt>
                <dd className="bidi-ltr shrink-0">
                  <Kbd>
                    <Kbd.Abbr keyValue="escape" />
                  </Kbd>
                </dd>
              </div>
            </dl>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
