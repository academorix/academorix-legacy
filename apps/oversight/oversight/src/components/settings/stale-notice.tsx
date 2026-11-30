import { ChangedWhileEditing } from "@/components/conflict-guard/conflict-guard";

/*
 * "Someone changed this" (`aborted`, reason `stale_revision`): nothing was written. The form keeps
 * what the person typed until they choose to reload; reloading asks for the current record again
 * and starts the form from it. Spec 7.5. The settings forms say it with the one shared notice
 * (`components/conflict-guard.tsx`), so every sheet of the app speaks the same words.
 */
export function StaleNotice({
  onReload,
  isPending = false,
}: {
  onReload: () => void;
  isPending?: boolean;
}) {
  return <ChangedWhileEditing isPending={isPending} onReload={onReload} />;
}
