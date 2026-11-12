import {
  useAdminStructure,
  useBusinessEntities,
  useConnectStatus,
  useCreateBusinessEntity,
  useMySecurity,
  useSaveSetting,
  useSetEntityVatStatus,
  useStartConnectOnboarding,
  useUpdateBusinessEntity,
} from "@academorix/api/react";
import type { Answers } from "@academorix/api";
import { isApiError } from "@academorix/api";
import {
  normaliseVatNumber,
  onboardingTax,
  ONBOARDING_PAYMENT_METHODS,
  vatRegistrable,
  type BusinessEntity,
  type OnboardingPaymentMethod,
  type SignupCountry,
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
  Switch,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState, type ComponentType, type SVGProps } from "react";

import {
  useConnectOAuthReturn,
  useLinkExistingStripe,
} from "@/components/dashboard/settings/connect-oauth";
import {
  vatAnswerInput,
  vatAnswerReady,
  VatAnswerFields,
  type VatAnswerValue,
} from "@/components/dashboard/settings/vat-status";
import { notify } from "@/components/platform";
import { InlineHelp } from "@/components/platform/inline-help";
import { isSecondFactorRequired } from "@/components/platform/errors";
import { openSecurityPrompt } from "@/components/platform/security-prompt";
import { useI18n } from "@/lib/i18n";

import { payloadDigest } from "./branch-rows";
import type { StepContext } from "./journey-runner";
import { CURRENCY_COUNTRY, errorText, list, str } from "./journey-shared";
import { SecurityCards } from "./security-cards";
import { stripeGate } from "./stripe-gate";
import { ContextNote, StepShell } from "./wizard-frame";

/*
 * The academy journey's fees step (rows 20.6, 20.12; backlog R5-R11; money audit J-L6, review
 * finding 4): payment methods, the Stripe card, the invoicing entity (created here, or summarised
 * with an in-place edit) and the first-period rule. The entity gets everything issuing needs: the
 * legal name, the registered address and the VAT answer (`PUT …/vat-status`: "Not registered for
 * VAT yet", or registered with the number and the day VAT applies from). The answers are written
 * to the settings commerce reads: `payments.methods` and `billing.prorateFirstPeriod` ("collect
 * offline" is cash and bank transfer there). Nothing in the step navigates out. The server stays
 * the judge of Connect (second factor) and of the VAT number.
 */

/** The step's method ids → the `payments.methods` ids commerce checks on every pay path. */
const SETTING_METHOD: Record<OnboardingPaymentMethod, string> = {
  card: "card",
  apple_pay: "applePay",
  bank_transfer: "bankTransfer",
  cash: "cash",
};

/**
 * `payments.methods` from the step's answers. Offline = cash and bank transfer only. The methods
 * the step does not ask about keep their defaults: wallet credit and the desk terminal stay on, and
 * a pay link (a card payment in the browser) follows cards.
 */
export function paymentMethodsSetting(methods: readonly string[], offline: boolean): string[] {
  const chosen = offline
    ? ["cash", "bankTransfer"]
    : methods.flatMap((m) => {
        const id = SETTING_METHOD[m as OnboardingPaymentMethod];
        return id ? [id] : [];
      });
  const out = new Set(chosen);
  if (out.has("card")) out.add("payLink");
  out.add("terminal");
  out.add("wallet");
  return [...out];
}

/** Whether an existing entity has what issuing needs (name, address, a VAT answer). */
export const entityComplete = (e: BusinessEntity | undefined, country: string): boolean =>
  !!e &&
  !!e.legalName.trim() &&
  !!e.address.trim() &&
  (!vatRegistrable(country) || e.vatStatus === "registered" || e.vatStatus === "not_registered");

const vatFromAnswers = (a: Answers | null): VatAnswerValue => {
  const st = str(a, "vatStatus");
  return {
    // "exempt" (an older answer) invoices without VAT: not registered.
    status: st === "registered" ? "registered" : st ? "not_registered" : null,
    number: str(a, "taxNumber") ?? "",
    effectiveFrom: str(a, "vatEffectiveFrom") ?? "",
  };
};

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
  const saveVat = useSetEntityVatStatus();
  const save = useSaveSetting();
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
  const [address, setAddress] = useState(str(a, "address") ?? "");
  const [vat, setVat2] = useState<VatAnswerValue>(vatFromAnswers(a));
  const [prorate, setProrate] = useState(a?.prorateFirstPeriod !== false);
  const wantsCard = methods.includes("card") && !offline;
  const connect = useConnectStatus(wantsCard);
  // No Stripe Connect in the academy's country yet (server's answer): no Connect button.
  const cardsOff = connect.data?.cardsAvailable === false && !connect.data.connected;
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
  const complete = entityComplete(entity, vatCountry);

  const answers = (over: Record<string, unknown> = {}): Answers =>
    ({
      methods,
      offline,
      legalName,
      address,
      vatStatus: vat.status,
      taxNumber: vat.number,
      vatEffectiveFrom: vat.effectiveFrom,
      prorateFirstPeriod: prorate,
      country,
      ...over,
    }) as Answers;
  const setVat = (v: VatAnswerValue) => {
    setVat2(v);
    setVatServerError(null);
    ctx.setAnswers(
      answers({ vatStatus: v.status, taxNumber: v.number, vatEffectiveFrom: v.effectiveFrom }),
    );
  };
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
  // Issuing needs a legal name, an address and a VAT answer (the server refuses an invoice
  // without them): ask for all three, and check the number against the country's format.
  const formReady =
    legalName.trim().length > 0 && address.trim().length > 0 && vatAnswerReady(vatCountry, vat);
  const vatFieldError = (e: unknown) =>
    isApiError(e, "invalid_argument") ? e.details.find((d) => d.field === "vatNumber") : undefined;

  function startEdit() {
    if (!entity) return;
    setLegalName(entity.legalName);
    setAddress(entity.address);
    setVat2({
      status:
        entity.vatStatus === "registered"
          ? "registered"
          : entity.vatStatus === "not_registered"
            ? "not_registered"
            : null,
      number: entity.vatNumber ?? "",
      effectiveFrom: entity.vatEffectiveFrom ?? "",
    });
    setVatServerError(null);
    setEntityError(null);
    setEditing(true);
  }

  async function saveEntity() {
    if (!entity) return;
    setEntityError(null);
    setVatServerError(null);
    if (!formReady) return;
    try {
      await updateEntity.mutateAsync({
        id: entity.id,
        patch: { legalName: legalName.trim(), address: address.trim() },
      });
      await saveVat.mutateAsync({ id: entity.id, ...vatAnswerInput(vatCountry, vat) });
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
      canContinue={usedMethods.length > 0 && !editing && (hasEntity ? complete : formReady)}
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
        // The switches commerce reads on every pay path (Settings, Sales & billing).
        const settingMethods = paymentMethodsSetting(usedMethods, offline);
        await save.mutateAsync({
          scope: "tenant",
          key: "payments.methods",
          value: settingMethods,
          idempotencyKey: ctx.writeKey(`payments.methods:${payloadDigest(settingMethods)}`),
        });
        await save.mutateAsync({
          scope: "tenant",
          key: "billing.prorateFirstPeriod",
          value: prorate,
          idempotencyKey: ctx.writeKey(`billing.prorateFirstPeriod:${String(prorate)}`),
        });
        if (!hasEntity) {
          const registered = vatCanRegister && vat.status === "registered";
          try {
            const created = await createEntity.mutateAsync({
              legalName: legalName.trim(),
              country,
              type: "company",
              vatNumber: registered ? normaliseVatNumber(vat.number) : null,
              crNumber: null,
              address: address.trim(),
              idempotencyKey: ctx.writeKey("entity"),
            });
            // The owner's VAT answer (with the day VAT applies from), so no reminder asks again.
            await saveVat.mutateAsync({
              id: created.id,
              ...vatAnswerInput(country, vat),
              idempotencyKey: ctx.writeKey(`entity-vat:${payloadDigest(vat)}`),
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

      {wantsCard && cardsOff ? (
        <Alert data-testid="fees-cards-unavailable" status="default">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("console.money.cardsUnavailable.title")}</Alert.Title>
            <Alert.Description>{t("console.money.cardsUnavailable.body")}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {wantsCard && !cardsOff ? (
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
              <dt className="text-muted">{t("console.onb.fees.address")}</dt>
              <dd className="whitespace-pre-line">
                {entity?.address.trim() ? entity.address : t("console.onb.fees.addressMissing")}
              </dd>
              {vatCanRegister ? (
                <>
                  <dt className="text-muted">{t("console.onb.fees.vatStatus")}</dt>
                  <dd>
                    {entity?.vatStatus === "registered" && entity.vatNumber ? (
                      <span>
                        {t("console.onb.fees.vatSummaryRegistered", {
                          number: entity.vatNumber,
                        })}
                      </span>
                    ) : entity?.vatStatus === "not_registered" ? (
                      t("console.onb.fees.vatSummary.not_registered")
                    ) : (
                      t("console.onb.fees.vatSummary.unanswered")
                    )}
                  </dd>
                </>
              ) : null}
            </dl>
            {!complete ? (
              <Alert status="warning">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>{t("console.onb.fees.entityIncomplete")}</Alert.Title>
                </Alert.Content>
              </Alert>
            ) : null}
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
              isRequired
              value={legalName}
              onChange={(v) => {
                setLegalName(v);
                ctx.setAnswers(answers({ legalName: v }));
              }}
            >
              <Label>{t("console.onb.fees.legalName")}</Label>
              <Input autoComplete="organization" />
            </TextField>
            <TextField
              isRequired
              value={address}
              onChange={(v) => {
                setAddress(v);
                ctx.setAnswers(answers({ address: v }));
              }}
            >
              <Label>{t("console.onb.fees.address")}</Label>
              <TextArea autoComplete="street-address" rows={2} />
              <Description>{t("console.onb.fees.addressHint")}</Description>
              <FieldError>{t("console.onb.fees.addressRequired")}</FieldError>
            </TextField>
            <VatAnswerFields
              country={vatCountry}
              serverNumberError={vatServerError}
              value={vat}
              onChange={setVat}
            />
            {editing ? (
              <div className="space-y-2">
                {entityError ? (
                  <p className="type-small text-danger" role="alert">
                    {entityError}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    isDisabled={!formReady}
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

      <div className="rounded-lg border border-separator p-3">
        <Switch
          className="flex-row items-start gap-3"
          isSelected={prorate}
          onChange={(on) => {
            setProrate(on);
            ctx.setAnswers(answers({ prorateFirstPeriod: on }));
          }}
        >
          <Switch.Content className="items-start">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <span className="flex flex-col gap-0.5">
              <Label>{t("console.onb.fees.prorateFirst")}</Label>
              <Description>{t("console.onb.fees.prorateFirstHint")}</Description>
            </span>
          </Switch.Content>
        </Switch>
      </div>
      <p className="type-small text-muted">{t("console.onb.fees.plansLater")}</p>
    </StepShell>
  );
}
