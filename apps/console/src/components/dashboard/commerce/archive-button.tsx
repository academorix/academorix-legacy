import { Button } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";

/**
 * Archive a price or policy version, behind one confirm: archiving the version in effect makes the
 * one before it apply at once, and an archived version cannot be brought back.
 */
export function ArchiveButton({
  isPending,
  onConfirm,
}: {
  isPending: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button isPending={isPending} size="sm" variant="danger-soft" onPress={() => setOpen(true)}>
        {t("console.pricing.archive")}
      </Button>
      <ConfirmDialog
        isOpen={open}
        spec={{
          title: t("console.money.fu.archive.title"),
          body: t("console.money.fu.archive.body"),
          confirmLabel: t("console.pricing.archive"),
        }}
        onConfirm={onConfirm}
        onOpenChange={setOpen}
      />
    </>
  );
}
