import { useT } from "@/components/i18n/i18n";
import type { RoomView } from "@academorix/collaboration";
import { Button } from "@heroui/react";
import { PencilToSquare, ArrowRotateRight } from "@gravity-ui/icons";
import { Notice } from "@/components/platform";

/*
 * Soft-lock (spec 047, 2.2): someone else is editing — say who, in text, and keep the form
 * editable. And 2.6: someone saved a newer version — offer "Reload" without touching the
 * unsaved input until the user chooses. Both are focusable regions so keyboard users reach
 * them (6.2).
 */

export function editingOthers(view: RoomView): string[] {
  return view.others.filter((p) => p.state === "editing").map((p) => p.name || "Someone");
}

export function SoftLockBanner({ view, noun }: { view: RoomView; noun: string }) {
  const names = editingOthers(view);
  if (!names.length) return null;
  const who =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return (
    <Notice icon={PencilToSquare} kind="warning">
      <p>
        <strong className="font-semibold">{who}</strong> {names.length === 1 ? "is" : "are"} editing
        this {noun}. You can keep working — if you both save, you’ll be asked whose changes to keep.
      </p>
    </Notice>
  );
}

/** A newer version was saved by someone else (`record_changed` above the version we hold). */
export function NewerVersionNotice({
  view,
  version,
  noun,
  onReload,
}: {
  view: RoomView;
  version: number;
  noun: string;
  onReload: () => void;
}) {
  const t = useT();
  const c = view.lastChange;
  if (!c || c.version <= version) return null;
  return (
    <Notice
      actions={
        <Button size="sm" variant="secondary" onPress={onReload}>
          <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("console.error.reload")}
        </Button>
      }
      kind="info"
    >
      <p>
        <strong className="font-semibold">{c.by || "Someone"}</strong> saved a newer version of this{" "}
        {noun}. Your unsaved changes stay until you reload.
      </p>
    </Notice>
  );
}
