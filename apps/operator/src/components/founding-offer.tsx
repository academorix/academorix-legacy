import type { OperatorTenantDetail } from "@academorix/api";
import { useOperatorTenantAction } from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  FOUNDING_OFFER_KEYS,
  formatMoney,
  foundingOffer,
  money,
} from "@academorix/domain";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  FieldError,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import {
  CLEAR_OFFER,
  canChangeOffer,
  offerChoices,
  offerFormProblem,
  offerNoticeKey,
  offerResultOf,
  offerStatus,
  offerValue,
  type OfferNoticeKey,
} from "@/lib/founding-offer";
import { useI18n } from "@/lib/i18n";
import { useReasonRule } from "@/components/reason-rule";
import { ActionError, Choice, Facts, Section } from "@/ui";

/*
 * The academy's founding offer (backlog L13, review finding 5 and item 7): the key, the monthly
 * price for the academy's own market and how long it is held, or why it does not apply, exactly
 * as the server answers it. "Change founding offer" sets or clears it with a reason while the
 * academy has not subscribed through checkout; the server re-checks that, the cap and the
 * deadline, and its refusal is shown as it comes. No price is ever computed or sent from here.
 */
export function FoundingOfferSection({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<OfferNoticeKey | null>(null);
  const offer = detail.offer;
  const lockMonths = foundingOffer(offer?.key)?.lockMonths ?? null;
  const status = offerStatus(offer, lockMonths);
  const price = (m: { amountMinor: number; currency: string } | null) =>
    m ? (
      <span className="tabular-nums">
        {t("ops.detail.offer.monthlyValue", {
          price: formatMoney(money(m.amountMinor, m.currency), locale),
        })}
      </span>
    ) : (
      "—"
    );
  const changeable = canChangeOffer(offer);

  return (
    <Section
      actions={
        changeable ? (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => {
              setNotice(null);
              setOpen(true);
            }}
          >
            {t("ops.detail.offer.action")}
          </Button>
        ) : null
      }
      title={t("ops.detail.offer.title")}
    >
      {notice ? (
        <p
          className="rounded-control border border-separator bg-surface px-3 py-2 text-sm"
          role="status"
        >
          {t(notice, { name: detail.tenant.name })}
        </p>
      ) : null}
      {status.kind === "none" ? (
        <p className="text-sm text-muted">{t("ops.detail.offer.none")}</p>
      ) : (
        <Facts
          items={[
            {
              label: t("ops.detail.offer.key"),
              value: <code dir="ltr">{status.key}</code>,
            },
            {
              label: t("ops.detail.offer.status"),
              value: (
                <Chip
                  color={status.kind === "applies" ? "success" : "warning"}
                  size="sm"
                  variant="soft"
                >
                  <Chip.Label>
                    {status.kind === "applies"
                      ? t("ops.detail.offer.applies")
                      : t("ops.detail.offer.notApplied")}
                  </Chip.Label>
                </Chip>
              ),
            },
            { label: t("ops.detail.offer.monthly"), value: price(status.monthly) },
            {
              label: t("ops.detail.offer.lock"),
              value:
                status.kind === "applies"
                  ? status.heldUntil
                    ? t("ops.detail.offer.heldUntil", { date: format.date(status.heldUntil) })
                    : "—"
                  : status.endedAt
                    ? t("ops.detail.offer.endedOn", { date: format.date(status.endedAt) })
                    : "—",
            },
          ]}
        />
      )}
      {status.kind === "notApplicable" ? (
        <p className="text-sm text-warning">
          {t(status.reasonKey, { months: status.months ?? "" })}
        </p>
      ) : null}
      {changeable ? null : <p className="text-xs text-muted">{t("ops.detail.offer.subscribed")}</p>}
      <OfferDialog
        detail={detail}
        isOpen={open}
        onClose={() => setOpen(false)}
        onDone={(k) => {
          setNotice(k);
          setOpen(false);
        }}
      />
    </Section>
  );
}

function OfferDialog({
  detail,
  isOpen,
  onClose,
  onDone,
}: {
  detail: OperatorTenantDetail;
  isOpen: boolean;
  onClose: () => void;
  onDone: (notice: OfferNoticeKey) => void;
}) {
  const { t } = useI18n();
  const act = useOperatorTenantAction();
  const [choice, setChoice] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const current = detail.offer?.key ?? null;
  const rule = useReasonRule();
  const problem = offerFormProblem({ choice, current, reason }, rule);

  const reset = () => {
    setChoice(null);
    setReason("");
    setTried(false);
    act.reset();
  };
  const close = () => {
    reset();
    onClose();
  };

  const optionLabel = (key: string) => {
    if (key === CLEAR_OFFER) return t("ops.detail.offer.dialog.clear");
    const o = foundingOffer(key);
    return o
      ? t("ops.detail.offer.dialog.option", {
          key,
          plan: ACADEMY_PLANS[o.plan].name,
          months: o.lockMonths,
        })
      : key;
  };

  const confirm = () => {
    setTried(true);
    if (problem || choice === null) return;
    act.mutate(
      {
        kind: "foundingOffer",
        id: detail.tenant.id,
        reason: reason.trim(),
        offer: offerValue(choice),
      },
      {
        onSuccess: (r) => {
          const result = offerResultOf(r);
          reset();
          // The page refetches either way; the notice only names what this call did.
          if (result) onDone(offerNoticeKey(result));
          else onClose();
        },
      },
    );
  };

  return (
    <AlertDialog.Backdrop isOpen={isOpen} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[500px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status="accent" />
            <AlertDialog.Heading>
              {t("ops.detail.offer.dialog.title", { name: detail.tenant.name })}
            </AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="space-y-3">
            <p className="text-sm text-muted">{t("ops.detail.offer.dialog.body")}</p>
            <Choice
              label={t("ops.detail.offer.dialog.choice")}
              options={offerChoices(FOUNDING_OFFER_KEYS, current).map((id) => ({
                id,
                label: optionLabel(id),
              }))}
              value={choice}
              onChange={setChoice}
            />
            {tried && problem === "choice" ? (
              <p className="text-sm text-danger" role="alert">
                {t("ops.detail.offer.dialog.choiceMissing")}
              </p>
            ) : null}
            {tried && problem === "unchanged" ? (
              <p className="text-sm text-danger" role="alert">
                {t("ops.detail.offer.dialog.unchanged")}
              </p>
            ) : null}
            <TextField
              className="w-full"
              isInvalid={tried && problem === "reason"}
              isRequired
              name="reason"
              value={reason}
              onChange={setReason}
            >
              <Label>{t("ops.tenants.reason")}</Label>
              <TextArea className="w-full" maxLength={rule.max} rows={3} />
              <Description>{t("ops.tenants.reasonHint")}</Description>
              <FieldError>{t("ops.detail.reasonShort", { min: rule.min })}</FieldError>
            </TextField>
            <ActionError error={act.error} />
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button isPending={act.isPending} variant="primary" onPress={confirm}>
              {t("ops.detail.offer.dialog.confirm")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
