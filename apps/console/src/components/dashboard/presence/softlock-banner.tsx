import { useT } from "@/lib/i18n";
import type { RoomView } from "@academorix/collaboration";
import { Button } from "@heroui/react";
import { PencilToSquare, ArrowRotateRight } from "@gravity-ui/icons";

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
    <div
      aria-live="polite"
      className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 type-small focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
      role="status"
      tabIndex={0}
    >
      <PencilToSquare aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <p>
        <strong className="font-semibold">{who}</strong> {names.length === 1 ? "is" : "are"} editing
        this {noun}. You can keep working — if you both save, you’ll be asked whose changes to keep.
      </p>
    </div>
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
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 type-small"
      role="status"
    >
      <p className="min-w-0 flex-1">
        <strong className="font-semibold">{c.by || "Someone"}</strong> saved a newer version of this{" "}
        {noun}. Your unsaved changes stay until you reload.
      </p>
      <Button size="sm" variant="secondary" onPress={onReload}>
        <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("console.error.reload")}
      </Button>
    </div>
  );
}
