import type { OperatorTenantDetail } from "@academorix/api";
import { useOperatorFoundingPlaces, useOperatorTenantAction } from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  FOUNDING_OFFER_KEYS,
  formatMoney,
  isAcademyPlanId,
  money,
} from "@academorix/domain";
import {
  AlertDialog,
  Button,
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
  grantableKeys,
  offerChoices,
  offerFormProblem,
  offerNoticeKey,
  offerResultOf,
  offerStatus,
  offerValue,
  placesLine,
  type OfferNoticeKey,
  type PlacesInput,
} from "@/functions/founding-offer.function";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { useI18n } from "@/components/i18n/i18n";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { ActionError, Choice, Facts, Section } from "@/components/ui";

/*
 * The academy's founding offer (backlog L13, review finding 5 and item 7; ACA-2135): the key, the
 * price during the offer (free by default), when its months end and the first charge falls, or why
 * it does not apply, exactly as the server answers it, with the places used of the total.
 * "Change founding offer" sets or clears it with a reason while the academy has not subscribed
 * through checkout; while every place is taken no offer can be picked and the reason is shown. The
 * server re-checks all of it and its refusal is shown as it comes. No price is computed or sent.
 */
export function FoundingOfferSection({ detail }: { detail: OperatorTenantDetail }) {
  const { t, format, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<OfferNoticeKey | null>(null);
  const places = useOperatorFoundingPlaces().data ?? null;
  const offer = detail.offer;
  const status = offerStatus(offer, places?.freeMonths ?? null);
  const line = placesLine(places);
  const price = (m: { amountMinor: number; currency: string } | null) =>
    m && m.amountMinor === 0 ? (
      t("ops.detail.offer.free")
    ) : m ? (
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
      {line ? (
        <p
          className={`text-sm ${line.key === "ops.offer.placesFull" ? "text-warning" : "text-muted"}`}
          role="status"
        >
          {t(line.key, { used: line.used, total: line.total })}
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
                <ToneChip
                  label={
                    status.kind === "applies"
                      ? t("ops.detail.offer.applies")
                      : t("ops.detail.offer.notApplied")
                  }
                  tone={status.kind === "applies" ? "success" : "warning"}
                />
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
            {
              label: t("ops.detail.offer.firstCharge"),
              value: offer?.firstChargeAt ? format.date(offer.firstChargeAt) : "—",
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
        places={places}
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
  places,
  isOpen,
  onClose,
  onDone,
}: {
  detail: OperatorTenantDetail;
  places: PlacesInput | null;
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
    return places
      ? t("ops.detail.offer.dialog.option", {
          key,
          plan: isAcademyPlanId(places.plan) ? ACADEMY_PLANS[places.plan].name : places.plan,
          months: places.freeMonths,
        })
      : key;
  };
  const choices = offerChoices(grantableKeys(FOUNDING_OFFER_KEYS, places), current);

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
            {places?.full && !current ? (
              <p className="text-sm text-warning" role="alert">
                {t("ops.offer.placesFull", { used: places.used, total: places.total })}
              </p>
            ) : null}
            {choices.length > 0 ? (
              <Choice
                label={t("ops.detail.offer.dialog.choice")}
                options={choices.map((id) => ({ id, label: optionLabel(id) }))}
                value={choice}
                onChange={setChoice}
              />
            ) : null}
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
            <Button slot="close" variant="secondary">
              {t("ops.tenants.cancel")}
            </Button>
            <Button
              isDisabled={choices.length === 0}
              isPending={act.isPending}
              variant="primary"
              onPress={confirm}
            >
              {t("ops.detail.offer.dialog.confirm")}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
