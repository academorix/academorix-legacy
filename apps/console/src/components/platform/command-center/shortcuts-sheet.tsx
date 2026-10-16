import { Kbd, Modal } from "@heroui/react";
import type { ReactNode } from "react";

import { isDesktop } from "@/lib/desktop";
import { useT } from "@/lib/i18n";

/** The console's keyboard shortcuts (spec 051 D7), every key drawn with HeroUI `Kbd`. */
export function ShortcutsSheet({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const mod = (key: string) => (
    <Kbd>
      <Kbd.Abbr keyValue="command" />
      <Kbd.Content>{key}</Kbd.Content>
    </Kbd>
  );
  const rows: { id: string; keys: ReactNode; text: string }[] = [
    { id: "palette", keys: mod("K"), text: t("console.shortcuts.palette") },
    { id: "assistant", keys: mod("J"), text: t("console.shortcuts.assistant") },
    { id: "sidebar", keys: mod("B"), text: t("console.shortcuts.sidebar") },
    {
      id: "help",
      keys: (
        <Kbd>
          <Kbd.Content>?</Kbd.Content>
        </Kbd>
      ),
      text: t("console.shortcuts.help"),
    },
    {
      id: "close",
      keys: (
        <Kbd>
          <Kbd.Abbr keyValue="escape" />
        </Kbd>
      ),
      text: t("console.shortcuts.close"),
    },
  ];
  // The desktop app's native menu adds these (a browser keeps ⌘N and ⇧⌘F for itself).
  if (isDesktop()) {
    const shifted = (key: string) => (
      <Kbd>
        <Kbd.Abbr keyValue="shift" />
        <Kbd.Abbr keyValue="command" />
        <Kbd.Content>{key}</Kbd.Content>
      </Kbd>
    );
    rows.splice(
      1,
      0,
      { id: "search", keys: shifted("F"), text: t("console.shortcuts.search") },
      { id: "newAthlete", keys: mod("N"), text: t("console.shortcuts.newAthlete") },
      { id: "preferences", keys: mod(","), text: t("console.shortcuts.preferences") },
    );
  }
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
              {rows.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-sm">{r.text}</dt>
                  <dd className="bidi-ltr shrink-0">{r.keys}</dd>
                </div>
              ))}
            </dl>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
