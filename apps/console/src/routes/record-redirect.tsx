import { isApiError } from "@academorix/api";
import { useResolveRecord } from "@academorix/api/react";
import { Button, Spinner } from "@heroui/react";
import { useCallback, useEffect } from "react";
import { useNavigate, useParams } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { ErrorState } from "@/components/platform/error-state";
import { recordHref } from "@/components/platform/records/record-links";
import { useI18n } from "@/components/i18n/i18n";

/*
 * `/r/<display id>` and `/r/<QR token>` (spec 056 §16): resolve inside the signed-in academy,
 * then replace the URL with the record's own page or drawer. An unknown id, another academy's
 * token or a revoked one all read "not found".
 */
export function RecordRedirect() {
  const { t } = useI18n();
  const { ref = "" } = useParams();
  const navigate = useNavigate();
  const resolve = useResolveRecord();
  const { mutate } = resolve;

  const run = useCallback(
    () =>
      mutate(ref, {
        onSuccess: (r) => void navigate(recordHref(r.type, r.publicId), { replace: true }),
      }),
    [ref, mutate, navigate],
  );
  useEffect(run, [run]);

  if (resolve.isError)
    return isApiError(resolve.error) && resolve.error.code === "not_found" ? (
      <div role="alert">
        <EmptyState
          action={
            <Button variant="secondary" onPress={() => void navigate("/")}>
              {t("console.records.home")}
            </Button>
          }
          title={t("console.records.notFoundTitle")}
          why={t("console.records.notFoundBody")}
        />
      </div>
    ) : (
      <ErrorState error={resolve.error} onRetry={run} />
    );
  return (
    <div aria-live="polite" className="flex items-center justify-center gap-2 p-10 text-muted">
      <Spinner size="sm" />
      <span className="type-small">{t("console.records.opening")}</span>
    </div>
  );
}
