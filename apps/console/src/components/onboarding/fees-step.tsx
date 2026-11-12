import {
  useAdminStructure,
  useBusinessEntities,
  useConnectStatus,
  useCreateBusinessEntity,
  useMySecurity,
  useSaveSettingsValues,
  useStartConnectOnboarding,
  useUpdateBusinessEntity,
} from "@academorix/api/react";
import type { Answers } from "@academorix/api";
import { isApiError } from "@academorix/api";
import {
  normaliseVatNumber,
  onboardingTax,
  ONBOARDING_PAYMENT_METHODS,
  vatNumberValid,
  vatRegistrable,
  VAT_STATUSES,
  type OnboardingPaymentMethod,
  type SignupCountry,
  type VatStatus,
} from "@academorix/domain";
import { ArrowRightArrowLeft, Check, CreditCard, LogoApple, Wallet } from "@gravity-ui/icons";
import {
  Alert,
  Button,
  Checkbox,
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  RadioGroup,
  Switch,
  TextField,
} from "@heroui/react";
import { useState, type ComponentType, type SVGProps } from "react";

import {
  useConnectOAuthReturn,
  useLinkExistingStripe,
} from "@/components/dashboard/settings/connect-oauth";
import { LabelAdornment } from "@/components/dashboard/help/field-help";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { notify } from "@/components/platform";
import { InlineHelp } from "@/components/platform/inline-help";
import { isSecondFactorRequired } from "@/components/platform/errors";
import { openSecurityPrompt } from "@/components/platform/security-prompt";
import { useI18n } from "@/lib/i18n";

import { payloadDigest } from "./branch-rows";
import type { StepContext } from "./journey-runner";
import { CURRENCY_COUNTRY, errorText, list, RadioCard, str } from "./journey-shared";
import { SecurityCards } from "./security-cards";
import { stripeGate } from "./stripe-gate";
import { ContextNote, StepShell } from "./wizard-frame";

/*
 * The academy journey's fees step (rows 20.6, 20.12; backlog R5-R11): payment methods, the Stripe
 * card, the invoicing entity (created here, or summarised with an in-place edit) and the joining
 * mid-cycle rule. Nothing in the step navigates out: enrolment, the entity edit and every help
 * text open in place. The server stays the judge of Connect (second factor) and of the VAT number.
 */

const METHOD_ICON: Record<OnboardingPaymentMethod, ComponentType<SVGProps<SVGSVGElement>>> = {
  card: CreditCard,
  apple_pay: LogoApple,
  bank_transfer: ArrowRightArrowLeft,
  cash: Wallet,
};
const ONLINE = (m: string) => m === "card" || m === "apple_pay";

export function FeesStep({ ctx }: { ctx: StepContext }) {
  const { t } = useI18n();
  const run = ctx.journey.run;
  const structure = useAdminStructure();
  const entities = useBusinessEntities();
  const createEntity = useCreateBusinessEntity();
  const save = useSaveSettingsValues();
  const startConnect = useStartConnectOnboarding();
  const existingStripe = useLinkExistingStripe("/onboarding/academy");
  useConnectOAuthReturn();
  const security = useMySecurity().data;
  const country =
    (run?.answers.profile?.country as SignupCountry | undefined) ??
    CURRENCY_COUNTRY[structure.data?.tenant.reportingCurrency ?? ""] ??
    "AE";
  const tax = onboardingTax(country);
  const a = ctx.answers;
  const [methods, setMethods] = useState<string[]>(list(a, "methods") ?? ["card", "cash"]);
  const [offline, setOffline] = useState(a?.offline === true);
  const [legalName, setLegalName] = useState(
    str(a, "legalName") ?? structure.data?.tenant.name ?? "",
  );
  const [vatStatus, setVatStatus] = useState<VatStatus>(
    (str(a, "vatStatus") as VatStatus | null) ?? "not_registered",
  );
  const [taxNumber, setTaxNumber] = useState(str(a, "taxNumber") ?? "");
  const [taxTouched, setTaxTouched] = useState(false);
  const [proration, setProration] = useState(str(a, "proration") ?? "daily");
  const wantsCard = methods.includes("card") && !offline;
  const connect = useConnectStatus(wantsCard);
  const entity = entities.data?.[0];
  const hasEntity = Boolean(entity);
  const updateEntity = useUpdateBusinessEntity();
  const [editing, setEditing] = useState(false);
  const [entityError, setEntityError] = useState<string | null>(null);
  // The server checks the VAT number by the same rule; its refusal is shown at the field.
  const [vatServerError, setVatServerError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const gate = stripeGate({
    passkeys: security?.passkeys ?? 0,
    totp: security?.totp === true,
    refused,
  });
  // The VAT rule follows the entity's own country once one exists, else the academy's country.
  const vatCountry = entity?.country ?? country;
  const vatCanRegister = vatRegistrable(vatCountry);

  const answers = (over: Record<string, unknown> = {}): Answers =>
    ({
      methods,
      offline,
      legalName,
      vatStatus,
      taxNumber,
      proration,
      country,
      ...over,
    }) as Answers;
  const toggleMethod = (m: string, on: boolean) => {
    const next = on ? [...methods, m] : methods.filter((x) => x !== m);
    setMethods(next);
    ctx.setAnswers(answers({ methods: next }));
  };

  async function openConnect() {
    setRefused(false);
    try {
      const back = `${window.location.origin}/onboarding/academy`;
      const r = await startConnect.mutateAsync({ returnUrl: back, refreshUrl: back, country });
      window.location.assign(r.url);
    } catch (e) {
      // Row 20.7: the server's refusal drives the enrolment prompt and the in-place cards.
      if (isSecondFactorRequired(e)) setRefused(true);
      throw new Error(
        isSecondFactorRequired(e)
          ? t("console.error.secondFactor.body")
          : errorText(e, t("console.onb.fees.connectUnavailable")),
        { cause: e },
      );
    }
  }
  const [connectError, setConnectError] = useState<string | null>(null);

  const usedMethods = offline ? methods.filter((m) => !ONLINE(m)) : methods;
  // VAT is optional: only a registered academy gives a number, checked against its country's
  // format once typed — never red before the founder has said they're registered.
  const askNumber = vatCanRegister && vatStatus === "registered" && (!hasEntity || editing);
  const numberValid = !askNumber || vatNumberValid(vatCountry, taxNumber);
  const showNumberError = askNumber && (taxTouched || taxNumber.length > 0) && !numberValid;
  const vatFieldError = (e: unknown) =>
    isApiError(e, "invalid_argument") ? e.details.find((d) => d.field === "vatNumber") : undefined;

  function startEdit() {
    if (!entity) return;
    setLegalName(entity.legalName);
    setTaxNumber(entity.vatNumber ?? "");
    setVatStatus(
      entity.vatNumber ? "registered" : vatStatus === "registered" ? "not_registered" : vatStatus,
    );
    setTaxTouched(false);
    setVatServerError(null);
    setEntityError(null);
    setEditing(true);
  }

  async function saveEntity() {
    if (!entity) return;
    setEntityError(null);
    setVatServerError(null);
    if (!legalName.trim() || !numberValid) {
      setTaxTouched(true);
      return;
    }
    try {
      await updateEntity.mutateAsync({
        id: entity.id,
        patch: {
          legalName: legalName.trim(),
          ...(vatCanRegister
            ? { vatNumber: askNumber ? normaliseVatNumber(taxNumber) : null }
            : {}),
        },
      });
      setEditing(false);
      notify.success(t("console.onb.fees.entitySaved"));
    } catch (e) {
      const d = vatFieldError(e);
      if (d) setVatServerError(d.message);
      else setEntityError(errorText(e, t("console.onb.error")));
    }
  }

  return (
    <StepShell
      canContinue={usedMethods.length > 0 && numberValid && !editing}
      formless
      context={
        <>
          <ContextNote title={t("console.onb.fees.whyTitle")}>
            {t("console.onb.fees.why")}
          </ContextNote>
          <ContextNote title={t("console.onb.fees.taxWhyTitle")}>
            {t("console.onb.fees.taxWhy")}
          </ContextNote>
        </>
      }
      illustration="fees"
      subtitle={t("console.onb.fees.subtitle")}
      title={t("console.onb.fees.title")}
      onContinue={async () => {
        await save.mutateAsync({
          key: "tenant:payments",
          values: { methods: usedMethods, collectOffline: offline },
          idempotencyKey: ctx.writeKey(
            `payments:${payloadDigest({ methods: usedMethods, offline })}`,
          ),
        });
        await save.mutateAsync({
          key: "tenant:memberships",
          values: { proration },
          idempotencyKey: ctx.writeKey(`memberships:${payloadDigest({ proration })}`),
        });
        if (!hasEntity && legalName.trim()) {
          try {
            await createEntity.mutateAsync({
              legalName: legalName.trim(),
              country,
              type: "company",
              vatNumber: askNumber ? normaliseVatNumber(taxNumber) : null,
              crNumber: null,
              address: "",
              idempotencyKey: ctx.writeKey("entity"),
            });
          } catch (e) {
            // The server checks the VAT number too: show its refusal at the field, stay here.
            const d = vatFieldError(e);
            if (!d) throw e;
            setVatServerError(d.message);
            return;
          }
        }
        await ctx.complete(answers({ methods: usedMethods }));
      }}
    >
      <section aria-labelledby="onb-methods" className="space-y-3">
        <h2 className="type-small font-medium" id="onb-methods">
          {t("console.onb.fees.methods")}
        </h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {ONBOARDING_PAYMENT_METHODS.map((m) => {
            const Icon = METHOD_ICON[m];
            const off = offline && ONLINE(m);
            return (
              <Checkbox
                key={m}
                className="rounded-lg border border-separator data-[selected=true]:border-accent"
                isDisabled={off}
                isSelected={methods.includes(m) && !off}
                onChange={(on) => toggleMethod(m, on)}
              >
                <Checkbox.Content className="flex w-full flex-1 items-center gap-2 p-3">
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                  <Label className="flex-1">{t(`console.onb.fees.method.${m}`)}</Label>
                  {ONLINE(m) ? (
                    <Chip size="sm" variant="soft">
                      {t("console.onb.fees.viaStripe")}
                    </Chip>
                  ) : null}
                </Checkbox.Content>
              </Checkbox>
            );
          })}
        </div>
        <div className="rounded-lg border border-separator p-3">
          <Switch
            className="flex-row items-start gap-3"
            isSelected={offline}
            onChange={(on) => {
              setOffline(on);
              ctx.setAnswers(answers({ offline: on }));
            }}
          >
            <Switch.Content className="items-start">
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <span className="flex flex-col gap-0.5">
                <Label>{t("console.onb.fees.offline")}</Label>
                <Description>{t("console.onb.fees.offlineHint")}</Description>
              </span>
            </Switch.Content>
          </Switch>
        </div>
        {usedMethods.length === 0 ? (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t("console.onb.fees.noMethod")}</Alert.Title>
            </Alert.Content>
          </Alert>
        ) : null}
      </section>

      {wantsCard ? (
        <section
          aria-labelledby="onb-stripe"
          className="w-full space-y-4 rounded-lg border border-separator bg-surface p-4"
          data-testid="fees-stripe"
        >
          <div className="flex items-start gap-3">
            <CreditCard aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="type-small font-medium" id="onb-stripe">
                {t("console.onb.fees.connect")}
              </h2>
              <p className="type-small text-muted">
                {connect.data?.state === "active"
                  ? t("console.onb.fees.connectActive")
                  : connect.data?.state === "onboarding" || connect.data?.state === "restricted"
                    ? `${t("console.onb.fees.connectInProgress", {
                        due: connect.data.currentlyDue.length,
                      })} ${t("console.onb.fees.connectLater")}`
                    : t("console.onb.fees.connectHint")}
              </p>
              {connectError ? (
                <p className="type-small text-danger" role="alert">
                  {connectError}
                </p>
              ) : null}
            </div>
            {connect.data?.state === "active" ? (
              <Chip color="success" size="sm" variant="soft">
                {t("console.onb.fees.connected")}
              </Chip>
            ) : null}
          </div>
          {connect.data?.state === "active" ? null : (
            <>
              {gate === "enrol" ? (
                <div className="space-y-3" data-testid="fees-stripe-enrol">
                  <p className="type-small">{t("console.onb.fees.connectNeedsSecurity")}</p>
                  <SecurityCards
                    passkeys={security?.passkeys ?? 0}
                    totp={security?.totp === true}
                  />
                </div>
              ) : null}
              {gate === "prove" ? (
                <div className="flex flex-wrap items-center gap-3" data-testid="fees-stripe-prove">
                  <p className="type-small min-w-0 flex-1">
                    {t("console.onb.fees.connectProveLine")}
                  </p>
                  <Button size="sm" variant="secondary" onPress={() => openSecurityPrompt()}>
                    {t("console.onb.fees.connectProveAction")}
                  </Button>
                </div>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Button
                    className="w-full"
                    isPending={startConnect.isPending}
                    variant="secondary"
                    onPress={() => {
                      setConnectError(null);
                      openConnect().catch((e: unknown) =>
                        setConnectError(e instanceof Error ? e.message : String(e)),
                      );
                    }}
                  >
                    {connect.data && connect.data.state !== "not_started"
                      ? t("console.onb.fees.connectContinue")
                      : t("console.onb.fees.connectStart")}
                  </Button>
                  {connect.data?.state === "not_started" || !connect.data ? (
                    <p className="type-caption text-muted">
                      {t("console.onb.fees.connectStartHelp")}
                    </p>
                  ) : null}
                </div>
                {connect.data?.state === "not_started" ? (
                  <div className="flex flex-col gap-1.5">
                    <Button
                      className="w-full"
                      isPending={existingStripe.isPending}
                      variant="tertiary"
                      onPress={() => void existingStripe.open()}
                    >
                      {t("console.settings.connect.haveAccount")}
                    </Button>
                    <p className="type-caption text-muted">
                      {t("console.onb.fees.connectHaveHelp")}
                    </p>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </section>
      ) : null}

      <section aria-labelledby="onb-tax" className="space-y-3">
        <h2 className="flex items-center gap-1.5 type-small font-medium" id="onb-tax">
          {t("console.onb.fees.tax")}
          <InlineHelp
            label={t("console.onb.fees.tax")}
            whatItIs={
              <>
                {tax.rateBps > 0
                  ? t("console.onb.fees.taxRate", {
                      rate: tax.rateBps / 100,
                      country: t.dynamic(`console.signup.country.${country}`, country),
                    })
                  : t("console.onb.fees.taxNone", {
                      country: t.dynamic(`console.signup.country.${country}`, country),
                    })}
                {tax.zatca ? ` ${t("console.onb.fees.zatca")}` : ""}
              </>
            }
          />
        </h2>
        {hasEntity && !editing ? (
          <div className="space-y-2" data-testid="fees-entity-summary">
            <p className="type-small flex items-center gap-1.5">
              <Check aria-hidden className="size-4 text-success" />
              {t("console.onb.fees.entityExists", { name: entity?.legalName ?? "" })}
            </p>
            <dl className="type-small grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]">
              <dt className="text-muted">{t("console.onb.fees.legalName")}</dt>
              <dd>{entity?.legalName}</dd>
              <dt className="text-muted">{t("console.onb.fees.entityCountry")}</dt>
              <dd>{t.dynamic(`console.signup.country.${vatCountry}`, vatCountry)}</dd>
              {vatCanRegister ? (
                <>
                  <dt className="text-muted">{t("console.onb.fees.vatStatus")}</dt>
                  <dd>
                    {entity?.vatNumber ? (
                      <span>
                        {t("console.onb.fees.vatSummaryRegistered", {
                          number: entity.vatNumber,
                        })}
                      </span>
                    ) : (
                      t(`console.onb.fees.vatSummary.${vatStatus}`)
                    )}
                  </dd>
                </>
              ) : null}
            </dl>
            <Button
              aria-label={t("console.onb.fees.entityEditLabel")}
              size="sm"
              variant="secondary"
              onPress={startEdit}
            >
              {t("console.onb.fees.entityEdit")}
            </Button>
          </div>
        ) : (
          <>
            <TextField
              value={legalName}
              onChange={(v) => {
                setLegalName(v);
                ctx.setAnswers(answers({ legalName: v }));
              }}
            >
              <Label>{t("console.onb.fees.legalName")}</Label>
              <Input autoComplete="organization" />
            </TextField>
            {vatCanRegister ? (
              <RadioGroup
                aria-label={t("console.onb.fees.vatStatus")}
                className="grid gap-2 sm:grid-cols-3"
                value={vatStatus}
                onChange={(v) => {
                  setVatStatus(v as VatStatus);
                  ctx.setAnswers(answers({ vatStatus: v }));
                }}
              >
                {VAT_STATUSES.map((st) => (
                  <RadioCard key={st} title={t(`console.onb.fees.vat.${st}`)} value={st} />
                ))}
              </RadioGroup>
            ) : null}
            {askNumber ? (
              <TextField
                isInvalid={showNumberError || vatServerError !== null}
                value={taxNumber}
                onBlur={() => setTaxTouched(true)}
                onChange={(v) => {
                  setTaxNumber(v);
                  setVatServerError(null);
                  ctx.setAnswers(answers({ taxNumber: v }));
                }}
              >
                <Label>{t("console.onb.fees.taxNumber")}</Label>
                <Input dir="ltr" inputMode="text" />
                <Description>
                  {t.dynamic(`console.onb.fees.vatFormat.${vatCountry}`, "")}
                </Description>
                <FieldError>{vatServerError ?? t("console.onb.fees.taxNumberInvalid")}</FieldError>
              </TextField>
            ) : null}
            {vatCanRegister && vatStatus !== "registered" ? (
              <Chip size="sm" variant="soft">
                {vatStatus === "exempt"
                  ? t("console.onb.fees.vatExempt")
                  : t("console.onb.fees.vatLater")}
              </Chip>
            ) : null}
            {editing ? (
              <div className="space-y-2">
                {entityError ? (
                  <p className="type-small text-danger" role="alert">
                    {entityError}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    isDisabled={!legalName.trim() || !numberValid}
                    isPending={updateEntity.isPending}
                    size="sm"
                    onPress={() => void saveEntity()}
                  >
                    {t("console.onb.fees.entitySave")}
                  </Button>
                  <Button
                    isDisabled={updateEntity.isPending}
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      setEditing(false);
                      setVatServerError(null);
                      setEntityError(null);
                    }}
                  >
                    {t("console.onb.fees.entityCancel")}
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>

      <LabelAdornment
        adornment={
          <InlineHelp
            label={t("console.onb.fees.proration")}
            whatItIs={t("console.onb.fees.prorationHint")}
            extra={
              <ul className="type-small list-disc space-y-1 ps-4">
                {(["daily", "none", "next"] as const).map((k) => (
                  <li key={k}>{t(`console.onb.fees.prorationHelp.${k}`)}</li>
                ))}
              </ul>
            }
          />
        }
      >
        <EnumCombobox
          description={t("console.onb.fees.prorationHint")}
          label={t("console.onb.fees.proration")}
          options={(["daily", "none", "next"] as const).map((k) => ({
            id: k,
            label: t(`console.onb.fees.proration.${k}`),
          }))}
          value={proration}
          onChange={(id) => {
            if (!id) return;
            setProration(id);
            ctx.setAnswers(answers({ proration: id }));
          }}
        />
      </LabelAdornment>
      <p className="type-small text-muted">{t("console.onb.fees.plansLater")}</p>
    </StepShell>
  );
}
