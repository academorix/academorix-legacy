import { useT } from "@/lib/i18n";
import { AlertDialog, Button } from "@heroui/react";
import { useState } from "react";

/*
 * Conflict Warning (spec 047, 2.5): a save carried an old version. "Reload their changes"
 * discards ours and loads theirs; "Overwrite" needs a second confirmation that names who will
 * lose their work. Text, not colour, carries the meaning; every action is a keyboard button.
 */
export function ConflictDialog({
  isOpen,
  by,
  noun,
  onReload,
  onOverwrite,
  onCancel,
}: {
  isOpen: boolean;
  /** Who saved the newer version, when presence knows. */
  by: string | null;
  noun: string;
  onReload: () => void;
  onOverwrite: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const done = (f: () => void) => () => {
    setConfirming(false);
    f();
  };
  const who = by || t("console.presence.conflict.someone");
  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && done(onCancel)()}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[480px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={confirming ? "danger" : "warning"} />
            <AlertDialog.Heading>
              {confirming
                ? t("console.presence.conflict.overwriteTitle", { who })
                : t("console.presence.conflict.changedTitle", { noun })}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <p className="type-small text-muted">
              {confirming
                ? t("console.presence.conflict.overwriteBody", { who })
                : t("console.presence.conflict.changedBody", { who })}
            </p>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            {confirming ? (
              <>
                <Button variant="tertiary" onPress={() => setConfirming(false)}>
                  {t("console.onb.back")}
                </Button>
                <Button variant="danger" onPress={done(onOverwrite)}>
                  {t("console.presence.conflict.overwriteConfirm", { who })}
                </Button>
              </>
            ) : (
              <>
                <Button variant="tertiary" onPress={() => setConfirming(true)}>
                  {t("console.presence.conflictDialog.overwrite")}
                </Button>
                <Button variant="primary" onPress={done(onReload)}>
                  {t("console.presence.conflictDialog.reloadTheirChanges")}
                </Button>
              </>
            )}
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
