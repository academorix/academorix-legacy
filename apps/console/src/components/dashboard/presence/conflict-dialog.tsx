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
  const [confirming, setConfirming] = useState(false);
  const done = (f: () => void) => () => {
    setConfirming(false);
    f();
  };
  const who = by || "Someone";
  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={(open) => !open && done(onCancel)()}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[480px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={confirming ? "danger" : "warning"} />
            <AlertDialog.Heading>
              {confirming ? `Overwrite ${who}’s changes?` : `This ${noun} changed while you edited`}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body>
            <p className="text-sm text-muted">
              {confirming
                ? `Your version replaces the one ${who} saved. Their changes are kept only in the history.`
                : `${who} saved a newer version. Reload to see their changes (your unsaved edits are discarded), or overwrite theirs with yours.`}
            </p>
          </AlertDialog.Body>
          <AlertDialog.Footer>
            {confirming ? (
              <>
                <Button variant="tertiary" onPress={() => setConfirming(false)}>
                  Back
                </Button>
                <Button variant="danger" onPress={done(onOverwrite)}>
                  Overwrite {who}’s changes
                </Button>
              </>
            ) : (
              <>
                <Button variant="tertiary" onPress={() => setConfirming(true)}>
                  Overwrite
                </Button>
                <Button variant="primary" onPress={done(onReload)}>
                  Reload their changes
                </Button>
              </>
            )}
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
