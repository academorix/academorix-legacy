import { useTrack } from "@academorix/analytics/react";
import { isApiError, newIdempotencyKey, type WorkspaceSlugAvailability } from "@academorix/api";
import {
  useCreateAcademy,
  useSignupAvailability,
  useSignupDataRegions,
  useWorkspaceSlugAvailability,
} from "@academorix/api/react";
import {
  DPA_VERSION,
  normalizeWorkspaceSlug,
  SIGNUP_COUNTRIES,
  SIGNUP_LANGUAGES,
  SIGNUP_SPORTS,
  sport,
  suggestWorkspaceSlug,
  validateAcademySignup,
  workspaceSlugProblem,
  type SignupCountry,
  type SignupFieldError,
  type SignupLanguage,
  type SportKey,
} from "@academorix/domain";
import { Check, CircleCheck, CircleExclamation } from "@gravity-ui/icons";
import {
  Button,
  Card,
  Description,
  FieldError,
  Input,
  Label,
  Spinner,
  TextField,
} from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { ExternalLink } from "@/components/platform/external-link";
import { useI18n } from "@/components/i18n/i18n";
import { landingUrl } from "@/functions/landing.function";
import { isNetworkFailure } from "@/functions/network-error.function";
import { fireSignupConversion, signupAttribution } from "@/functions/signup-ads.function";
import { workspaceHost } from "@/functions/workspace-host.function";
import { Notice } from "@/components/platform";

import { RegionChoice } from "./region-choice";

/*
 * Sign-up step 3 — the academy: name, sports (chips), country (UAE / KSA / the rest of the
 * GCC), the language it starts in, and the workspace address — prefilled from the name until
 * edited, with a debounced live availability check. `validateAcademySignup` is the same rule
 * set the server runs; uniqueness is the server's answer. One idempotency key per attempt:
 * a retry of the same details replays, changed details are a new attempt. With the visitor's
 * Advertising yes from the landing, the request carries the ad attribution and the sign-up
 * pixels fire with the server's conversion id (`lib/signup-ads.ts`, row 20.16). Creating the
 * academy accepts the data processing agreement for it (`DPA_VERSION`, linked under the button);
 * the server records the version, the time and the founder on the academy.
 */

type FieldName = SignupFieldError["field"];

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function AcademyStep({ onCreated }: { onCreated: (name: string) => void }) {
  const { t, locale } = useI18n();
  const create = useCreateAcademy();
  // Invite-only: the operator-issued code is part of the form.
  const needsInvite = useSignupAvailability().data?.open === false;
  const [inviteCode, setInviteCode] = useState("");
  // ADR 0046: the data-region choice, only with `tenancy.signup.regionPicker` on (the server's
  // answer). Off, nothing is shown or sent and the academy lives in the cell's own region.
  const regions = useSignupDataRegions().data;
  const regionPicker = regions?.pickerEnabled === true;
  const track = useTrack();
  const [name, setName] = useState("");
  const [sports, setSports] = useState<SportKey[]>([]);
  const [country, setCountry] = useState<SignupCountry | null>(null);
  const [language, setLanguage] = useState<SignupLanguage>(locale === "ar" ? "ar" : "en");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [slugServerError, setSlugServerError] = useState<string | null>(null);
  const attempt = useRef<{ sig: string; key: string } | null>(null);

  const effectiveSlug = slugEdited ? normalizeWorkspaceSlug(slug) : suggestWorkspaceSlug(name);
  const debouncedSlug = useDebounced(effectiveSlug, 350);
  const checkable = debouncedSlug.length > 0 && workspaceSlugProblem(debouncedSlug) === null;
  const availability = useWorkspaceSlugAvailability(debouncedSlug, checkable);
  const settled = debouncedSlug === effectiveSlug;

  const draft = {
    name,
    sports,
    country: country ?? "",
    language,
    slug: effectiveSlug,
  };
  const problems = validateAcademySignup(draft);
  const message = (f: FieldName): string | undefined => {
    const p = problems.find((x) => x.field === f);
    if (!p) return undefined;
    if (f === "name")
      return name.trim().length > 80
        ? t("console.signup.academy.error.nameLong")
        : t("console.signup.academy.error.name");
    if (f === "sports") return t("console.signup.academy.error.sports");
    if (f === "country") return t("console.signup.academy.error.country");
    if (f === "language") return t("console.signup.academy.error.language");
    return workspaceSlugProblem(effectiveSlug) === "reserved"
      ? t("console.signup.slug.reserved")
      : t("console.signup.slug.invalid");
  };
  const taken = settled && availability.data?.available === false ? availability.data : null;
  // Format problems and a server refusal read under the field; "taken" reads in the live
  // status below it (with the suggestion), so it only marks the field invalid.
  const slugError =
    (effectiveSlug || submitted ? message("slug") : undefined) ?? slugServerError ?? undefined;
  const slugInvalid = Boolean(slugError) || Boolean(taken);

  const show = (f: Exclude<FieldName, "slug">) => (submitted ? message(f) : undefined);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (problems.length || !country) return;
    if (taken) return;
    if (needsInvite && !inviteCode.trim()) {
      setServerError(t("console.signup.academy.error.invite"));
      return;
    }
    const input = {
      name: name.trim(),
      sports,
      country,
      language,
      slug: effectiveSlug,
      ...(regionPicker && regions ? { dataRegion: regions.cellRegion } : {}),
      ...(needsInvite ? { inviteCode: inviteCode.trim() } : {}),
    };
    const sig = JSON.stringify(input);
    if (attempt.current?.sig !== sig) attempt.current = { sig, key: newIdempotencyKey() };
    try {
      // Ad attribution only with the visitor's Advertising yes from the landing (row 20.16);
      // outside the attempt signature, so a retry of the same details still replays.
      const attribution = signupAttribution();
      const r = await create.mutateAsync({
        ...input,
        ...(attribution ? { attribution } : {}),
        // T16: the DPA linked under the button is in the page's language; the server records its hash.
        documentLocale: locale === "ar" ? "ar" : "en",
        idempotencyKey: attempt.current.key,
      });
      track("funnel_step", { step: "academy_created", surface: "console" });
      fireSignupConversion(r.conversionEventId);
      onCreated(r.name);
    } catch (err) {
      if (isApiError(err) && err.details.some((d) => d.field === "slug")) {
        setSlugServerError(err.message);
        attempt.current = null;
        return;
      }
      setServerError(
        isApiError(err) && err.details.some((d) => d.field === "dataRegion")
          ? t("console.signup.academy.error.region")
          : isApiError(err, "unauthenticated")
            ? t("console.signup.academy.error.signedOut")
            : isApiError(err, "resource_exhausted")
              ? t("console.signup.error.rateLimited")
              : isNetworkFailure(err)
                ? t("auth.error.network")
                : isApiError(err)
                  ? err.message
                  : t("console.signup.error.generic"),
      );
    }
  }

  const countryOptions = SIGNUP_COUNTRIES.map((c) => ({
    id: c,
    label: t(`console.signup.country.${c}`),
    group:
      c === "AE" || c === "SA"
        ? t("console.signup.academy.countryGroup.main")
        : t("console.signup.academy.countryGroup.gcc"),
  }));

  return (
    <Card className="space-y-5 p-5">
      <div className="space-y-1">
        <h1 className="type-h3">{t("console.signup.academy.title")}</h1>
        <p className="type-small text-muted">{t("console.signup.academy.subtitle")}</p>
      </div>

      <form noValidate className="space-y-5" onSubmit={(e) => void submit(e)}>
        {needsInvite ? (
          <TextField
            fullWidth
            isRequired
            name="inviteCode"
            value={inviteCode}
            onChange={setInviteCode}
          >
            <Label>{t("console.signup.academy.inviteCode")}</Label>
            <Input autoCapitalize="none" autoCorrect="off" dir="ltr" spellCheck={false} />
            <Description>{t("console.signup.academy.inviteCodeHint")}</Description>
          </TextField>
        ) : null}

        <TextField
          fullWidth
          isInvalid={Boolean(show("name"))}
          isRequired
          name="academyName"
          value={name}
          onChange={setName}
        >
          <Label>{t("console.signup.academy.name")}</Label>
          <Input
            autoComplete="organization"
            placeholder={t("console.signup.academy.namePlaceholder")}
          />
          <FieldError>{show("name")}</FieldError>
        </TextField>

        <SportChips error={show("sports")} value={sports} onChange={setSports} />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <EnumCombobox
            errorMessage={show("country")}
            isRequired
            label={t("console.signup.academy.country")}
            options={countryOptions}
            placeholder={t("console.signup.academy.countryPlaceholder")}
            value={country}
            onChange={(id) =>
              setCountry(
                (SIGNUP_COUNTRIES as readonly string[]).includes(id ?? "")
                  ? (id as SignupCountry)
                  : null,
              )
            }
          />
          <LanguageChoice error={show("language")} value={language} onChange={setLanguage} />
        </div>

        <div className="space-y-2">
          <TextField
            fullWidth
            isInvalid={slugInvalid}
            isRequired
            name="slug"
            value={effectiveSlug}
            onChange={(v) => {
              setSlugEdited(true);
              setSlug(v);
              setSlugServerError(null);
            }}
          >
            <Label>{t("console.signup.academy.slug")}</Label>
            <Input autoCapitalize="none" autoCorrect="off" dir="ltr" spellCheck={false} />
            <Description>{t("console.signup.academy.slugHint")}</Description>
            <FieldError>{slugError}</FieldError>
          </TextField>
          <SlugStatus
            availability={settled && checkable ? (availability.data ?? null) : null}
            checking={
              Boolean(effectiveSlug) && !message("slug") && (!settled || availability.isFetching)
            }
            failed={settled && checkable && availability.isError}
            onUse={(s) => {
              setSlugEdited(true);
              setSlug(s);
              setSlugServerError(null);
            }}
          />
          {effectiveSlug ? (
            <p className="type-small text-muted">
              {t("console.signup.academy.preview")}{" "}
              <bdi className="font-semibold text-foreground" dir="ltr">
                {workspaceHost(effectiveSlug) ?? effectiveSlug}
              </bdi>
            </p>
          ) : null}
        </div>

        {regionPicker && regions ? (
          // One live region per cell, so the choice is fixed to it; the others are shown disabled.
          <RegionChoice
            cellRegion={regions.cellRegion}
            value={regions.cellRegion}
            onChange={() => undefined}
          />
        ) : null}

        {serverError ? (
          <Notice kind="danger" role="alert">
            {serverError}
          </Notice>
        ) : null}

        <Button fullWidth isPending={create.isPending} type="submit">
          {t("console.signup.academy.submit")}
        </Button>
        <p className="type-caption text-center text-muted">{t("console.signup.planFreeNote")}</p>
        {/* Founding the academy accepts the DPA for it; the server records the version, time and founder. */}
        <p className="type-caption text-center text-muted">
          {t("console.signup.academy.dpa", { version: DPA_VERSION })}{" "}
          <ExternalLink
            className="underline underline-offset-2"
            href={landingUrl(`${locale === "ar" ? "/ar" : ""}/legal/dpa`)}
          >
            {t("console.signup.academy.dpaLink")}
          </ExternalLink>
        </p>
      </form>
    </Card>
  );
}

/** Live availability under the slug field (announced politely). */
export function SlugStatus({
  availability,
  checking,
  failed,
  onUse,
}: {
  availability: WorkspaceSlugAvailability | null;
  checking: boolean;
  failed: boolean;
  onUse: (slug: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div aria-live="polite" className="min-h-6" data-testid="slug-status">
      {checking ? (
        <span className="type-small inline-flex items-center gap-2 text-muted">
          <Spinner aria-hidden size="sm" />
          {t("console.signup.slug.checking")}
        </span>
      ) : failed ? (
        <span className="type-small text-muted">{t("console.signup.slug.checkFailed")}</span>
      ) : availability?.available ? (
        <span className="type-small inline-flex items-center gap-1.5 font-semibold text-success">
          <CircleCheck aria-hidden className="size-4" />
          {t("console.signup.slug.available")}
        </span>
      ) : availability ? (
        <span className="type-small inline-flex flex-wrap items-center gap-2 text-danger">
          <CircleExclamation aria-hidden className="size-4" />
          {availability.reason === "taken"
            ? t("console.signup.slug.taken")
            : availability.reason === "reserved"
              ? t("console.signup.slug.reserved")
              : t("console.signup.slug.invalid")}
          {availability.suggestion ? (
            <Button size="sm" variant="secondary" onPress={() => onUse(availability.suggestion!)}>
              {t("console.signup.slug.useSuggestion", { slug: availability.suggestion })}
            </Button>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

/** Multi-select sport chips (toggle buttons, `aria-pressed`), labels from the catalog. */
function SportChips({
  value,
  onChange,
  error,
}: {
  value: readonly SportKey[];
  onChange: (v: SportKey[]) => void;
  error?: string;
}) {
  const { t } = useI18n();
  const labelId = useId();
  const errorId = useId();
  return (
    <div className="space-y-2">
      <p className="type-small font-medium" id={labelId}>
        {t("console.signup.academy.sports")}
        <span aria-hidden className="ms-0.5 text-danger">
          *
        </span>
      </p>
      <div
        aria-describedby={error ? errorId : undefined}
        aria-labelledby={labelId}
        className="flex flex-wrap gap-2"
        role="group"
      >
        {SIGNUP_SPORTS.map((key) => {
          const on = value.includes(key);
          return (
            <button
              key={key}
              aria-pressed={on}
              className={clsx(
                "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 type-small transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus",
                on
                  ? "border-(--lit-edge) bg-accent-soft font-semibold text-foreground"
                  : "border-separator text-muted hover:text-foreground",
              )}
              type="button"
              onClick={() => onChange(on ? value.filter((s) => s !== key) : [...value, key])}
            >
              {on ? <Check aria-hidden className="size-3.5" /> : null}
              {t.dynamic(`console.signup.sport.${key}`, sport(key).name)}
            </button>
          );
        })}
      </div>
      <p className="type-caption text-muted">{t("console.signup.academy.sportsHint")}</p>
      {error ? (
        <p className="type-small text-danger" id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The academy's starting language: two native radios drawn as chips (keyboard: arrows). */
function LanguageChoice({
  value,
  onChange,
  error,
}: {
  value: SignupLanguage;
  onChange: (v: SignupLanguage) => void;
  error?: string;
}) {
  const { t } = useI18n();
  const labelId = useId();
  const hintId = useId();
  const name = useId();
  return (
    <div className="space-y-2">
      <p className="type-small font-medium" id={labelId}>
        {t("console.signup.academy.language")}
        <span aria-hidden className="ms-0.5 text-danger">
          *
        </span>
      </p>
      <div
        aria-describedby={hintId}
        aria-labelledby={labelId}
        className="flex flex-wrap gap-2"
        role="radiogroup"
      >
        {SIGNUP_LANGUAGES.map((l) => (
          <label key={l} className="relative">
            <input
              checked={value === l}
              className="peer sr-only"
              name={name}
              type="radio"
              value={l}
              onChange={() => onChange(l)}
            />
            <span
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-separator px-3.5 type-small text-muted transition-colors peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:font-semibold peer-checked:text-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-focus hover:text-foreground"
              lang={l}
            >
              {value === l ? <Check aria-hidden className="size-3.5" /> : null}
              {t(`console.signup.language.${l}`)}
            </span>
          </label>
        ))}
      </div>
      <p className="type-caption text-muted" id={hintId}>
        {t("console.signup.academy.languageHint")}
      </p>
      {error ? <p className="type-small text-danger">{error}</p> : null}
    </div>
  );
}
