import { EmptyState } from "@/components/platform/empty-state";
import { PageHeader } from "@/components/dashboard/ui";
import { useT } from "@/lib/i18n";

/** Any console path without a route: every nav item has its own page, so this is a typo or a stale link. */
export function NotFoundRoute() {
  const t = useT();
  return (
    <div className="space-y-6">
      <title>{`${t("console.notFound.title")} · Academorix Console`}</title>
      <PageHeader title={t("console.notFound.title")} />
      <EmptyState
        illustration="error"
        title={t("console.notFound.heading")}
        why={t("console.notFound.body")}
      />
    </div>
  );
}
