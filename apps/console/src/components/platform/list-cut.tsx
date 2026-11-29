import { useT } from "@/components/i18n/i18n";

export { EXCEPTION_LIST_CAP, INVOICE_LIST_CAP, listCut } from "./list-cut-model";

/**
 * The sentence beside a total built on a list the server cut (lead verdict N1; the rule is in
 * list-cut-model.ts). Nothing when the list is whole.
 */
export function ListCutNote({ cut }: { cut: number | null }) {
  const t = useT();
  if (cut === null) return null;
  return (
    <p className="type-small text-muted" data-testid="list-cut">
      {t("console.platform.listCut", { count: cut })}
    </p>
  );
}
