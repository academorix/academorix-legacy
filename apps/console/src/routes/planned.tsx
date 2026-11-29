import { StatePage } from "@/components/platform/state-page";
import { PageHeader } from "@/components/dashboard/ui";
import { useT } from "@/components/i18n/i18n";

/** Any console path without a route: every nav item has its own page, so this is a typo or a stale link. */
export function NotFoundRoute() {
  const t = useT();
  return (
    <div className="space-y-6">
      <title>{`${t("console.notFound.title")} · Academorix Console`}</title>
      <PageHeader title={t("console.notFound.title")} />
      <StatePage
        body={t("console.notFound.body")}
        illustration="error"
        testId="empty-state"
        title={t("console.notFound.heading")}
      />
    </div>
  );
}
