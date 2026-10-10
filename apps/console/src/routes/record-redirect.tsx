import { isApiError } from "@academorix/api";
import { useResolveRecord } from "@academorix/api/react";
import { Button, Spinner } from "@heroui/react";
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router";

import { recordHref } from "@/components/platform/records/record-links";
import { useI18n } from "@/lib/i18n";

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

  useEffect(() => {
    mutate(ref, {
      onSuccess: (r) => void navigate(recordHref(r.type, r.publicId), { replace: true }),
    });
  }, [ref, mutate, navigate]);

  if (resolve.isError)
    return (
      <div className="mx-auto max-w-md space-y-3 p-6 text-center" role="alert">
        <h1 className="type-title">{t("console.records.notFoundTitle")}</h1>
        <p className="text-sm text-muted">
          {isApiError(resolve.error) && resolve.error.code === "not_found"
            ? t("console.records.notFoundBody")
            : t("console.records.resolveFailed")}
        </p>
        <Button variant="secondary" onPress={() => void navigate("/")}>
          {t("console.records.home")}
        </Button>
      </div>
    );
  return (
    <div aria-live="polite" className="flex items-center justify-center gap-2 p-10 text-muted">
      <Spinner size="sm" />
      <span className="text-sm">{t("console.records.opening")}</span>
    </div>
  );
}
