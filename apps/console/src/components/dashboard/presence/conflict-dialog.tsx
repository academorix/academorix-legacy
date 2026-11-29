import { useT } from "@/components/i18n/i18n";
import { AlertDialog, Button } from "@heroui/react";
import { useState } from "react";

/*
 * Conflict Warning (spec 047, 2.5): a save carried an old version. "Reload their changes"
 * discards ours and loads theirs; "Overwrite" needs a second confirmation that names who will
 * lose their work. Text, not colour, carries the meaning; every action is a keyboard button.
 * Without `onOverwrite` (records where replacing someone's newer save is never offered: an
 * athlete's profile, a medical record) the only way forward is to reload and redo the change.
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
  by?: string | null;
  /** The record's word in the title of the overwrite form ("board"). */
  noun?: string;
  onReload: () => void;
  onOverwrite?: () => void;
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
                : onOverwrite && noun
                  ? t("console.presence.conflict.changedTitle", { noun })
                  : t("console.error.conflict.title")}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <p className="type-small text-muted">
              {confirming
                ? t("console.presence.conflict.overwriteBody", { who })
                : onOverwrite
                  ? t("console.presence.conflict.changedBody", { who })
                  : t("console.error.conflict.body")}
            </p>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            {confirming ? (
              <>
                <Button variant="tertiary" onPress={() => setConfirming(false)}>
                  {t("console.onb.back")}
                </Button>
                <Button variant="danger" onPress={done(onOverwrite ?? onCancel)}>
                  {t("console.presence.conflict.overwriteConfirm", { who })}
                </Button>
              </>
            ) : (
              <>
                {onOverwrite ? (
                  <Button variant="tertiary" onPress={() => setConfirming(true)}>
                    {t("console.presence.conflictDialog.overwrite")}
                  </Button>
                ) : (
                  <Button variant="tertiary" onPress={done(onCancel)}>
                    {t("console.form.cancel")}
                  </Button>
                )}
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
