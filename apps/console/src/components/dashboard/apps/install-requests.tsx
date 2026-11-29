import type { AddOnRequestView } from "@academorix/api";
import { useDeclineAddOnRequest } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Button } from "@heroui/react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { formatDate } from "../format";
import { SettingsCard } from "../settings/kit";
import { APP_NAME, PLAN } from "./install-words";

/*
 * The Apps page's Requests tab (ACA-2606): what staff asked the owners to add from an app's install
 * drawer, with the price the server quoted when they asked. Shown only to whoever the server lets
 * read the list (`settings.billing.manage`); Add opens the app's drawer (`/apps/<appId>`), where the
 * server re-checks the price and the plan before anything is added; Decline answers the request.
 */

const buttonLinkClass =
  "type-small inline-flex min-h-8 items-center rounded-control px-2 text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-focus";

export function AppRequests({ requests }: { requests: readonly AddOnRequestView[] }) {
  const t = useT();
  const decline = useDeclineAddOnRequest();
  const title = t("console.apps.install.requests.title");
  return (
    <SettingsCard flush helper={t("console.apps.install.requests.helper")} title={title}>
      {requests.length === 0 ? (
        <EmptyState
          className="py-6"
          title={t("console.apps.install.requests.empty")}
          why={t("console.apps.install.requests.emptyWhy")}
        />
      ) : (
        <ul aria-label={title} className="divide-y divide-separator">
          {requests.map((r) => {
            const key = APP_NAME[r.addOn];
            const name = key ? t(key) : t("console.apps.install.app.unknown");
            const who = r.requestedByName ?? t("console.apps.install.requests.someone");
            const price = formatMoney({ amountMinor: r.priceMinor, currency: r.currency });
            return (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <span className="min-w-0 space-y-0.5">
                  <span className="block truncate font-medium">{name}</span>
                  <span className="type-small block text-muted">
                    {t("console.apps.install.requests.line", {
                      who,
                      price:
                        r.priceMinor > 0
                          ? t("console.apps.install.requests.priceOn", {
                              price,
                              plan: t(PLAN[r.plan]),
                            })
                          : t("console.apps.install.requests.byUse", { plan: t(PLAN[r.plan]) }),
                    })}
                  </span>
                  <span className="type-caption block text-muted">
                    {t("console.apps.install.requests.asked")}{" "}
                    <time dateTime={r.createdAt}>{formatDate(r.createdAt)}</time>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <Button
                    aria-label={t("console.apps.install.requests.declineNamed", { name, who })}
                    isPending={decline.isPending && decline.variables?.id === r.id}
                    size="sm"
                    variant="tertiary"
                    onPress={() =>
                      decline.mutate(
                        { id: r.id },
                        {
                          onSuccess: () =>
                            notify.success(t("console.apps.install.requests.declined", { name })),
                          onError: (e) => notify.apiError(e),
                        },
                      )
                    }
                  >
                    {t("console.apps.install.requests.decline")}
                  </Button>
                  <Link
                    aria-label={t("console.apps.install.requests.addNamed", { name })}
                    className={buttonLinkClass}
                    to={`/apps/${r.appId}`}
                  >
                    {t("console.apps.install.requests.add")}
                  </Link>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}
