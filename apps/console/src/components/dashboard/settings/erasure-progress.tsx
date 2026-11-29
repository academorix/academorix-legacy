import { ArrowDownToLine, ChevronDown, CircleCheck } from "@gravity-ui/icons";
import { useClosureCertificateLink } from "@academorix/api/react";
import { Button, Disclosure } from "@heroui/react";

import { notify } from "@/components/platform/notify";
import { useI18n } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { erasureReceipts, erasureStages, type ClosureView } from "./erasure-model";

/**
 * The closure's stages with the dates the server gave, each service's erasure receipt and, for
 * the owner who closed the academy, the certificate of erasure (ACA-854). Colour is never the
 * only signal: each stage carries a word for its state. Only what `GET /tenancy/close` answers is
 * shown; the certificate link is asked for on press (a five-minute signed URL, never cached).
 */
export function ErasureProgress({ closure }: { closure: ClosureView }) {
  const { t } = useI18n();
  const stages = erasureStages(closure);
  if (!stages) return null;
  const receipts = erasureReceipts(closure);
  return (
    <div className="space-y-3">
      <ol aria-label={t("console.settings.privacy.erasure.label")} className="space-y-2">
        {stages.map((s) => (
          <li key={s.key} className="flex min-h-11 items-center gap-3">
            <CircleCheck
              aria-hidden
              className={s.state === "done" ? "size-4 text-success" : "size-4 text-muted"}
            />
            <span className="type-small text-foreground">
              {t(`console.settings.privacy.erasure.stage.${s.key}`)}
              {s.at ? ` · ${formatDate(s.at)}` : ""}
            </span>
            <span className="type-small text-muted ms-auto">
              {t(`console.settings.privacy.erasure.state.${s.state}`)}
            </span>
          </li>
        ))}
      </ol>
      {receipts ? (
        <Disclosure>
          <Disclosure.Heading>
            <Button slot="trigger" variant="secondary">
              {t("console.settings.privacy.erasure.receipts", {
                done: receipts.done,
                total: receipts.total,
              })}
              <Disclosure.Indicator>
                <ChevronDown aria-hidden className="size-4" />
              </Disclosure.Indicator>
            </Button>
          </Disclosure.Heading>
          <Disclosure.Content>
            <Disclosure.Body className="pt-3">
              <ul
                aria-label={t("console.settings.privacy.erasure.receiptsLabel")}
                className="space-y-1"
              >
                {receipts.rows.map((r) => (
                  <li key={r.service} className="flex min-h-9 flex-wrap items-center gap-x-3">
                    <span className="type-small font-mono text-foreground">{r.service}</span>
                    <span className="type-small text-muted">{formatDate(r.handledAt)}</span>
                    {r.retained.length ? (
                      <span className="type-small text-muted ms-auto">
                        {t("console.settings.privacy.erasure.kept", {
                          tables: r.retained.join(", "),
                        })}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Disclosure.Body>
          </Disclosure.Content>
        </Disclosure>
      ) : null}
      {closure.certificateFileId ? <CertificateDownload closure={closure} /> : null}
    </div>
  );
}

function CertificateDownload({ closure }: { closure: ClosureView }) {
  const { t } = useI18n();
  // Idle until pressed: the link is signed for five minutes and fetched fresh each time.
  const link = useClosureCertificateLink(false);
  return (
    <div className="space-y-2">
      <p className="type-small text-muted">
        {t("console.settings.privacy.erasure.certificate", {
          date: closure.certificateIssuedAt ? formatDate(closure.certificateIssuedAt) : "",
        })}
      </p>
      <Button
        variant="secondary"
        isPending={link.isFetching}
        aria-label={t("console.settings.privacy.erasure.download")}
        onPress={async () => {
          const r = await link.refetch();
          if (r.data?.url) window.open(r.data.url, "_blank", "noopener,noreferrer");
          else if (r.error) notify.apiError(r.error);
        }}
      >
        <ArrowDownToLine aria-hidden className="size-4" />
        {t("console.settings.privacy.erasure.download")}
      </Button>
    </div>
  );
}
