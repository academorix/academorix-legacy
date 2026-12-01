import { useSaveSiteVisibility, useSiteVisibility } from "@academorix/api/react";
import {
  SITE_PASSWORD_MAX,
  SITE_VISIBILITY_MODES,
  siteContactProblem,
  sitePasswordProblem,
  type SiteVisibilityMode,
  type SiteVisibilityWire,
} from "@academorix/domain";
import { CircleCheck, Clock, Eye, Lock, Wrench } from "@gravity-ui/icons";
import {
  Button,
  Description,
  Input,
  Label,
  Radio,
  RadioGroup,
  Skeleton,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { PageHeader } from "@/components/dashboard/ui";
import { ErrorState, Notice, StatusChip, notify } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { DubaiDateTimeField } from "./dubai-time";
import { PlainText } from "./fields";
import { WebsiteStrings } from "./website-strings";

/*
 * Route: /website/visibility — "Who sees your website" (Website → Visibility; marketing
 * site-visibility.ts). Four modes as radio cards (ui.md "Choices that need a sentence each"):
 *
 *   coming_soon  a branded holding page with "Notify me when we open" (the new academy's default)
 *   password     the site behind one shared password: preview protection, not a lock for private
 *                details (the page says so); the password is sent once and never shown again
 *   live         the published site
 *   maintenance  a short "We'll be back" page with an optional end time (Dubai time, as the editor)
 *
 * The holding modes take the contact details the holding page shows. The server decides who may
 * change it (`site.content.edit` behind `sites.builder`; `canEdit`), audits it with enums only and
 * takes the site out of search for every mode but live. Saving asks first: it changes what every
 * visitor sees.
 */

const MODE_ICON: Record<SiteVisibilityMode, typeof Eye> = {
  coming_soon: Clock,
  password: Lock,
  live: Eye,
  maintenance: Wrench,
};

const MODE_TONE: Record<SiteVisibilityMode, "success" | "warning" | "accent" | "default"> = {
  coming_soon: "accent",
  password: "warning",
  live: "success",
  maintenance: "default",
};

export function WebsiteVisibilityRoute() {
  return (
    <WebsiteStrings>
      <VisibilityPage />
    </WebsiteStrings>
  );
}

function VisibilityPage() {
  const t = useT();
  const q = useSiteVisibility();
  const title = t("console.website.visibility.title");
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <title>{title}</title>
      <PageHeader
        description={
          q.data?.host
            ? t("console.website.visibility.lineHost", { host: q.data.host })
            : t("console.website.visibility.line")
        }
        title={title}
      />
      {q.isPending ? (
        <div aria-busy className="grid gap-3">
          <Skeleton className="h-24 w-full rounded-surface" />
          <Skeleton className="h-64 w-full rounded-surface" />
        </div>
      ) : q.isError || !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <VisibilityPanel key={q.data.changedAt ?? "default"} view={q.data} />
      )}
    </div>
  );
}

function VisibilityPanel({ view }: { view: SiteVisibilityWire }) {
  const t = useT();
  const save = useSaveSiteVisibility();
  const [mode, setMode] = useState<SiteVisibilityMode>(view.mode);
  const [password, setPassword] = useState("");
  const [until, setUntil] = useState<string | null>(view.maintenanceUntil);
  const [phone, setPhone] = useState(view.contactPhone ?? "");
  const [email, setEmail] = useState(view.contactEmail ?? "");
  const [asking, setAsking] = useState(false);
  const readOnly = !view.canEdit;
  const holding = mode !== "live";
  const needsPassword = mode === "password" && !view.hasPassword;
  const passwordProblem = password ? sitePasswordProblem(password) : null;
  const contactProblem = holding ? siteContactProblem(phone || null, email || null) : null;
  const blocked =
    readOnly ||
    (needsPassword && !password) ||
    passwordProblem !== null ||
    contactProblem !== null ||
    save.isPending;
  const modeLabel = (m: SiteVisibilityMode) => t.dynamic(`console.website.visibility.mode.${m}`, m);

  const run = () =>
    save.mutateAsync(
      {
        mode,
        ...(mode === "password" && password ? { password } : {}),
        maintenanceUntil: mode === "maintenance" ? until : null,
        contactPhone: phone.trim() || null,
        contactEmail: email.trim() || null,
      },
      {
        onSuccess: (next) => {
          setPassword("");
          notify.success(t("console.website.visibility.saved", { mode: modeLabel(next.mode) }));
        },
        onError: (e) => notify.apiError(e),
      },
    );

  return (
    <section
      aria-labelledby="visibility-title"
      className="grid gap-5 rounded-surface border border-separator bg-surface p-5"
    >
      <header className="flex flex-wrap items-start gap-3">
        <span className="grid min-w-0 flex-1 gap-1">
          <h2 className="type-h3" id="visibility-title">
            {t("console.website.visibility.who")}
          </h2>
          <span className="type-caption text-muted">
            {view.chosen
              ? t("console.website.visibility.chosenLine")
              : t("console.website.visibility.defaultLine")}
          </span>
        </span>
        <StatusChip
          icon={view.mode === "live" ? CircleCheck : MODE_ICON[view.mode]}
          label={t("console.website.visibility.now", { mode: modeLabel(view.mode) })}
          tone={MODE_TONE[view.mode]}
        />
      </header>

      <RadioGroup
        aria-labelledby="visibility-title"
        className="grid gap-2"
        isDisabled={readOnly}
        value={mode}
        onChange={(v) => {
          const next = SITE_VISIBILITY_MODES.find((m) => m === v);
          if (next) setMode(next);
        }}
      >
        {SITE_VISIBILITY_MODES.map((m) => {
          const Icon = MODE_ICON[m];
          return (
            <Radio key={m} className="mt-0!" value={m}>
              <Radio.Content className="flex w-full items-start gap-3 rounded-surface border border-separator p-3 data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-(--lit-edge) data-[selected=true]:bg-accent-soft/40">
                <Radio.Control className="mt-0.5">
                  <Radio.Indicator />
                </Radio.Control>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="type-small flex items-center gap-1.5 font-semibold!">
                    <Icon aria-hidden className="size-4 shrink-0" />
                    {modeLabel(m)}
                  </span>
                  <span className="type-caption text-muted">
                    {t.dynamic(`console.website.visibility.modeLine.${m}`, "")}
                  </span>
                </span>
              </Radio.Content>
            </Radio>
          );
        })}
      </RadioGroup>

      {!view.published && (mode === "live" || mode === "password") ? (
        <Notice kind="info">{t("console.website.visibility.notPublished")}</Notice>
      ) : null}

      {mode === "password" ? (
        <div className="grid gap-3">
          <Notice kind="warning">{t("console.website.visibility.passwordNotLock")}</Notice>
          <TextField
            isDisabled={readOnly}
            isInvalid={passwordProblem !== null}
            isRequired={needsPassword}
            maxLength={SITE_PASSWORD_MAX}
            type="password"
            value={password}
            onChange={setPassword}
          >
            <Label className="type-small font-medium!">
              {view.hasPassword
                ? t("console.website.visibility.passwordNew")
                : t("console.website.visibility.password")}
            </Label>
            <Input autoComplete="new-password" dir="ltr" spellCheck={false} />
            <Description>
              {passwordProblem
                ? t("console.website.visibility.passwordShort")
                : view.hasPassword
                  ? t("console.website.visibility.passwordKept")
                  : t("console.website.visibility.passwordHelp")}
            </Description>
          </TextField>
        </div>
      ) : null}

      {mode === "maintenance" ? (
        <DubaiDateTimeField
          help={t("console.website.visibility.untilHelp")}
          label={t("console.website.visibility.until")}
          value={until}
          onChange={setUntil}
        />
      ) : null}

      {holding ? (
        <fieldset className="grid gap-3">
          <legend className="type-small mb-1 font-semibold!">
            {t("console.website.visibility.contact")}
          </legend>
          <p className="type-caption text-muted">{t("console.website.visibility.contactHelp")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <PlainText
              inputMode="tel"
              isDisabled={readOnly}
              label={t("console.website.visibility.phone")}
              maxLength={32}
              value={phone}
              onChange={setPhone}
            />
            <PlainText
              inputMode="email"
              isDisabled={readOnly}
              label={t("console.website.visibility.email")}
              maxLength={254}
              value={email}
              onChange={setEmail}
            />
          </div>
          {contactProblem ? (
            <p className="type-caption text-danger" role="alert">
              {t("console.website.visibility.contactInvalid")}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      <ul className="grid gap-1.5">
        {holding ? (
          <li className="type-caption text-muted">{t("console.website.visibility.searchOff")}</li>
        ) : null}
        <li className="type-caption text-muted">{t("console.website.visibility.previewNote")}</li>
      </ul>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button isDisabled={blocked} isPending={save.isPending} onPress={() => setAsking(true)}>
          {t("console.website.visibility.save")}
        </Button>
      </div>

      <ConfirmDialog
        isOpen={asking}
        spec={{
          title: t("console.website.visibility.confirmTitle", { mode: modeLabel(mode) }),
          body: t.dynamic(`console.website.visibility.confirmBody.${mode}`, ""),
          confirmLabel: t("console.website.visibility.save"),
          tone: "default",
        }}
        onConfirm={run}
        onOpenChange={setAsking}
      />
    </section>
  );
}
