import { Modal } from "@heroui/react";

import { useT } from "@/lib/i18n";

import { ShortcutKbd } from "../shortcuts/shortcut-kbd";
import { SHORTCUT_ORDER, SHORTCUTS } from "../shortcuts/shortcuts";

/**
 * The console's keyboard shortcuts (spec 051 D7), listed straight from the shortcut registry so
 * the sheet can't disagree with what is bound; every key drawn with HeroUI `Kbd`.
 */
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
              {SHORTCUT_ORDER.map((id) => (
                <div key={id} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-sm">{t(SHORTCUTS[id].label)}</dt>
                  <dd className="shrink-0">
                    <ShortcutKbd always id={id} />
                  </dd>
                </div>
              ))}
            </dl>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
