import { COUNTRY_REVIEW_ACTIONS, type CountryReviewAction } from "@academorix/api";
import { useResolveCountryReview } from "@academorix/api/react";
import { Button, Chip, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import { Choice, ReasonDialog } from "@/ui";

/*
 * Billing-country review (row 20.17). The country guard flags a subscription `country_mismatch`
 * when the payer's card, billing address or VAT country points at a more expensive price book
 * than the academy's pinned billing country. An operator resolves it here: clear the flag,
 * re-quote on the billing country's own book, or correct the pinned country. The server needs a
 * reason and records the action in the academy's audit log.
 */

const ISO2 = /^[A-Za-z]{2}$/;

export function hasCountryMismatch(
  s: { reviewFlag?: string | null } | null | undefined,
): s is { reviewFlag: "country_mismatch" } {
  return s?.reviewFlag === "country_mismatch";
}

/** The warning chip (the label carries the meaning; colour is not the only signal). */
export function CountryMismatchChip() {
  const { t } = useI18n();
  return (
    <Chip color="warning" size="sm" variant="soft">
      <Chip.Label>{t("ops.subs.flag.countryMismatch")}</Chip.Label>
    </Chip>
  );
}

/**
 * The flag with its Resolve action. `compact` is the grid cell (chip + button); the full layout
 * is the academy page's notice, with the guard's note.
 */
export function CountryReview({
  tenantId,
  name,
  note,
  compact,
}: {
  tenantId: string;
  name: string;
  note: string | null | undefined;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const resolve = (
    <Button
      aria-label={t("ops.subs.review.resolveOf", { name })}
      size="sm"
      variant="secondary"
      onPress={() => setOpen(true)}
    >
      {t("ops.subs.review.resolve")}
    </Button>
  );
  const dialog = open ? (
    <CountryReviewDialog
      name={name}
      note={note ?? null}
      tenantId={tenantId}
      onClose={() => setOpen(false)}
    />
  ) : null;

  if (compact)
    return (
      <>
        <CountryMismatchChip />
        {resolve}
        {dialog}
      </>
    );
  return (
    <div className="space-y-2 rounded-control border border-separator p-3" role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CountryMismatchChip />
        {resolve}
      </div>
      <p className="type-small text-muted">{t("ops.subs.review.notice")}</p>
      {note ? <ReviewNote note={note} /> : null}
      {dialog}
    </div>
  );
}

/** The guard's own note: what it saw (card / address / VAT countries) and what it did. */
function ReviewNote({ note }: { note: string }) {
  const { t } = useI18n();
  return (
    <div className="space-y-0.5 type-small">
      <p className="type-caption text-muted">{t("ops.subs.review.note")}</p>
      <p dir="ltr" className="text-start">
        {note}
      </p>
    </div>
  );
}

function CountryReviewDialog({
  tenantId,
  name,
  note,
  onClose,
}: {
  tenantId: string;
  name: string;
  note: string | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const resolve = useResolveCountryReview();
  const [action, setAction] = useState<CountryReviewAction | null>(null);
  const [country, setCountry] = useState("");
  const code = country.trim();
  const countryOk = ISO2.test(code);
  const canConfirm = action !== null && (action !== "set_country" || countryOk);

  return (
    <ReasonDialog
      body={t("ops.subs.review.body")}
      canConfirm={canConfirm}
      confirmLabel={action ? t(`ops.subs.review.confirm.${action}`) : t("ops.subs.review.resolve")}
      error={resolve.error}
      isOpen
      isPending={resolve.isPending}
      title={t("ops.subs.review.title", { name })}
      onClose={onClose}
      onConfirm={(reason) => {
        if (!action || !canConfirm) return;
        resolve.mutate(
          {
            id: tenantId,
            action,
            reason,
            ...(action === "set_country" ? { country: code.toUpperCase() } : {}),
          },
          { onSuccess: onClose },
        );
      }}
    >
      {note ? <ReviewNote note={note} /> : null}
      <Choice
        label={t("ops.subs.review.actionLabel")}
        options={COUNTRY_REVIEW_ACTIONS.map((a) => ({
          id: a,
          label: t(`ops.subs.review.action.${a}`),
        }))}
        value={action}
        onChange={setAction}
      />
      {action ? (
        <p className="type-small text-muted">{t(`ops.subs.review.hint.${action}`)}</p>
      ) : null}
      {action === "set_country" ? (
        <TextField
          isInvalid={code.length > 0 && !countryOk}
          isRequired
          name="country"
          value={country}
          onChange={(v) => setCountry(v.toUpperCase())}
        >
          <Label>{t("ops.subs.review.country")}</Label>
          <Input autoCapitalize="characters" dir="ltr" maxLength={2} placeholder="AE" />
          <FieldError>{t("ops.subs.review.countryInvalid")}</FieldError>
        </TextField>
      ) : null}
    </ReasonDialog>
  );
}
