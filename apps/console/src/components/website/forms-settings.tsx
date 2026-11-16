import { useSaveSiteFormSettings, useSiteFormSettings } from "@academorix/api/react";
import {
  SITE_FORM_DEFAULTS,
  SITE_FORM_MAX_KEPT_PLACES,
  type SiteFormSettings,
} from "@academorix/domain";
import {
  Button,
  Checkbox,
  Description,
  Label,
  NumberField,
  Radio,
  RadioGroup,
} from "@heroui/react";
import { CircleXmark } from "@gravity-ui/icons";
import { useState } from "react";
import { Link } from "react-router";

import { OverlaySheet } from "@/components/dashboard/drawer";
import { EntityCombobox } from "@/components/dashboard/pickers";
import { Notice, StatusChip, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { useDrawerWidth } from "./drawer-width";
import { Toggle } from "./fields";
import { EditorDrawer, EditorCrumb } from "./editor-bits";

/*
 * The booking form settings (canvas EditorForms, SiteTrialInstant "The setting"): opened from the
 * Book a trial form section. What families can book, how the family's email or phone is
 * confirmed, how website trials are booked (staff confirm, the default; or automatically while
 * places are open, with places kept for staff), the words above the button, where requests land
 * and the staff notice. Saved through marketing `PUT /marketing/site/forms` (audited, ids only).
 */

type ConfirmBy = SiteFormSettings["confirmBy"];
const CONFIRM: ConfirmBy[] = ["email", "sms", "choose"];

/** Provider names are brand names: never translated. */
const SMS_PROVIDERS: Record<string, string> = { unifonic: "Unifonic", twilio: "Twilio" };

const cardCls =
  "flex w-full items-start gap-3 rounded-[6px] border border-separator p-3 transition-colors data-[hovered=true]:bg-surface-secondary data-[selected=true]:border-mark data-[selected=true]:bg-accent-soft/40";

export function FormsSettingsDrawer({
  isOpen,
  onOpenChange,
  academyName,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  academyName: string;
}) {
  const t = useT();
  const width = useDrawerWidth("forms", "narrow", "standard");
  const q = useSiteFormSettings();
  const save = useSaveSiteFormSettings();
  // The saved settings until the first change; then the edit (dropped on close or save).
  const [edit, setEdit] = useState<SiteFormSettings | null>(null);
  const draft = edit ?? q.data?.settings ?? SITE_FORM_DEFAULTS;
  const set = <K extends keyof SiteFormSettings>(k: K, v: SiteFormSettings[K]) =>
    setEdit({ ...draft, [k]: v });
  const openChange = (open: boolean) => {
    if (!open) setEdit(null);
    onOpenChange(open);
  };
  const programmes = q.data?.programmes ?? [];
  const smsReady = q.data?.smsReady ?? false;
  const provider = q.data?.smsProvider ? (SMS_PROVIDERS[q.data.smsProvider] ?? null) : null;
  const team = q.data?.team ?? [];
  const people = q.data?.people ?? [];
  const named = draft.noticeUserIds.flatMap((id) => people.filter((p) => p.userId === id));
  const ticked = draft.bookable === "all" ? programmes.length : draft.programmes.length;

  const onSave = () =>
    save.mutate(draft, {
      onSuccess: () => {
        notify.success(t("console.website.forms.saved"));
        openChange(false);
      },
      onError: (e) =>
        notify.danger(e instanceof Error ? e.message : t("console.website.forms.saveFailed")),
    });

  return (
    <OverlaySheet
      ariaLabel={t("console.website.forms.title")}
      isOpen={isOpen}
      size={width.size}
      onOpenChange={openChange}
    >
      <EditorDrawer
        cancelLabel={t("console.website.forms.cancel")}
        headerActions={width.button}
        footerStart={
          <span className="type-caption text-muted">{t("console.website.forms.savedAsYouGo")}</span>
        }
        primary={{
          label: t("console.website.forms.use"),
          onPress: onSave,
          isPending: save.isPending,
          isDisabled: !q.data,
        }}
        crumb={<EditorCrumb>{t("console.website.forms.subtitle")}</EditorCrumb>}
        title={t("console.website.forms.title")}
      >
        {q.isError ? (
          <p className="type-small text-muted" role="status">
            {t("console.website.forms.unavailable")}
          </p>
        ) : (
          <div className="grid gap-8">
            {/* What families can book */}
            <section aria-labelledby="f-book" className="grid gap-3">
              <h3 className="text-sm leading-snug font-semibold" id="f-book">
                {t("console.website.forms.bookTitle")}
              </h3>
              <RadioGroup
                aria-labelledby="f-book"
                className="grid gap-1"
                value={draft.bookable}
                onChange={(v) => set("bookable", v === "chosen" ? "chosen" : "all")}
              >
                <Radio value="all">
                  <Radio.Content className="flex w-full items-center gap-2">
                    <Radio.Control>
                      <Radio.Indicator />
                    </Radio.Control>

                    <span className="type-small grow">{t("console.website.forms.bookAll")}</span>
                    <span className="type-caption text-muted">
                      {t("console.website.forms.bookAllCount", { n: programmes.length })}
                    </span>
                  </Radio.Content>
                </Radio>
                <Radio value="chosen">
                  <Radio.Content>
                    <Radio.Control>
                      <Radio.Indicator />
                    </Radio.Control>

                    <span className="type-small">{t("console.website.forms.bookChosen")}</span>
                  </Radio.Content>
                </Radio>
              </RadioGroup>
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <Label className="type-small font-medium!">
                    {t("console.website.forms.programmes")}
                  </Label>
                  <span className="type-caption text-muted">
                    {t("console.website.forms.ticked", { n: ticked, total: programmes.length })}
                  </span>
                </div>
                <ul className="grid gap-1 rounded-[6px] border border-separator bg-surface-secondary p-1.5">
                  {programmes.map((p) => {
                    const on = draft.bookable === "all" || draft.programmes.includes(p.ref);
                    return (
                      <li key={p.ref}>
                        <Checkbox
                          className="w-full items-start rounded-field p-2"
                          isDisabled={draft.bookable === "all"}
                          isSelected={on}
                          onChange={(v) =>
                            set(
                              "programmes",
                              v
                                ? [...draft.programmes, p.ref]
                                : draft.programmes.filter((r) => r !== p.ref),
                            )
                          }
                        >
                          <Checkbox.Content className="flex w-full items-start gap-3">
                            <Checkbox.Control className="mt-0.5">
                              <Checkbox.Indicator />
                            </Checkbox.Control>

                            <span className="grid gap-1">
                              <span className="type-small font-semibold!">{p.label}</span>
                              <span className="type-caption text-muted">
                                {[
                                  p.place,
                                  p.trialDates
                                    ? t("console.website.forms.datesOpen", { n: p.trialDates })
                                    : t("console.website.forms.noDates"),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                              {p.full ? (
                                <span className="flex flex-wrap items-center gap-2">
                                  <StatusChip
                                    icon={CircleXmark}
                                    label={t("console.website.forms.full")}
                                    tone="default"
                                  />
                                  <span className="type-caption text-muted">
                                    {t("console.website.forms.fullHelp")}
                                  </span>
                                </span>
                              ) : null}
                            </span>
                          </Checkbox.Content>
                        </Checkbox>
                      </li>
                    );
                  })}
                </ul>
                <span className="type-caption text-muted">
                  {t("console.website.forms.programmesHint")}
                </span>
              </div>
            </section>

            {/* Confirm the family's email or phone */}
            <section aria-labelledby="f-conf" className="grid gap-3">
              <h3 className="text-sm leading-snug font-semibold" id="f-conf">
                {t("console.website.forms.confirmTitle")}
              </h3>
              <p className="type-small text-muted">{t("console.website.forms.confirmHelp")}</p>
              <RadioGroup
                aria-labelledby="f-conf"
                className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                value={draft.confirmBy}
                onChange={(v) =>
                  set("confirmBy", (CONFIRM.find((c) => c === v) ?? "choose") as ConfirmBy)
                }
              >
                {CONFIRM.map((c) => (
                  <Radio className="mt-0! w-full" key={c} value={c}>
                    <Radio.Content className={cardCls}>
                      <Radio.Control className="mt-0.5">
                        <Radio.Indicator />
                      </Radio.Control>
                      <span className="type-caption font-semibold!">
                        {t.dynamic(`console.website.forms.confirm.${c}`, c)}
                      </span>
                    </Radio.Content>
                  </Radio>
                ))}
              </RadioGroup>
              {smsReady ? (
                <span className="flex flex-wrap items-center gap-2 type-caption text-muted">
                  <span>
                    {provider
                      ? t("console.website.forms.smsVia", { provider })
                      : t("console.website.forms.smsReady")}
                  </span>
                  <Link className="text-link underline-offset-2 hover:underline" to="/apps">
                    {t("console.website.forms.change")}
                  </Link>
                </span>
              ) : (
                <Notice kind="warning" title={t("console.website.forms.smsMissing")}>
                  <span className="grid gap-1">
                    <span>{t("console.website.forms.smsMissingHelp")}</span>
                    <Link className="text-link underline-offset-2 hover:underline" to="/apps">
                      {t("console.website.forms.openSmsApp")}
                    </Link>
                  </span>
                </Notice>
              )}
            </section>

            {/* Trials from the website (SiteTrialInstant) */}
            <section aria-labelledby="f-trial" className="grid gap-3">
              <h3 className="text-sm leading-snug font-semibold" id="f-trial">
                {t("console.website.forms.trialTitle")}
              </h3>
              <RadioGroup
                aria-labelledby="f-trial"
                className="grid gap-2"
                value={draft.trialMode}
                onChange={(v) => set("trialMode", v === "auto" ? "auto" : "staff")}
              >
                {(["staff", "auto"] as const).map((m) => (
                  <Radio className="mt-0! w-full" key={m} value={m}>
                    <Radio.Content className={cardCls}>
                      <Radio.Control className="mt-0.5">
                        <Radio.Indicator />
                      </Radio.Control>
                      <span className="grid gap-0.5">
                        <span className="type-small font-semibold!">
                          {t.dynamic(`console.website.forms.mode.${m}`, m)}
                        </span>
                        <span className="type-caption text-muted">
                          {t.dynamic(`console.website.forms.mode.${m}Help`, "")}
                        </span>
                      </span>
                    </Radio.Content>
                  </Radio>
                ))}
              </RadioGroup>
              <NumberField
                className="grid gap-1"
                isDisabled={draft.trialMode !== "auto"}
                maxValue={SITE_FORM_MAX_KEPT_PLACES}
                minValue={0}
                value={draft.keptPlaces}
                onChange={(v) =>
                  set(
                    "keptPlaces",
                    Number.isNaN(v)
                      ? 0
                      : Math.max(0, Math.min(SITE_FORM_MAX_KEPT_PLACES, Math.round(v))),
                  )
                }
              >
                <Label className="type-small font-medium!">{t("console.website.forms.kept")}</Label>
                <NumberField.Group className="w-32">
                  <NumberField.DecrementButton />
                  <NumberField.Input className="w-full" />
                  <NumberField.IncrementButton />
                </NumberField.Group>
                <Description>
                  {draft.trialMode === "auto"
                    ? t("console.website.forms.keptHelp")
                    : t("console.website.forms.keptOff")}
                </Description>
              </NumberField>
              <Toggle
                help={t("console.website.forms.coachEmailHelp")}
                isDisabled={draft.trialMode !== "auto"}
                isSelected={draft.coachEmail}
                label={t("console.website.forms.coachEmail")}
                onChange={(v) => set("coachEmail", v)}
              />
            </section>

            {/* What families read above the button */}
            <section aria-labelledby="f-note" className="grid gap-3">
              <h3 className="text-sm leading-snug font-semibold" id="f-note">
                {t("console.website.forms.noteTitle")}
              </h3>
              <blockquote className="rounded-[6px] border border-separator bg-surface-secondary p-3 type-small">
                {t("console.website.forms.note", { name: academyName })}
              </blockquote>
              <span className="type-caption text-muted">{t("console.website.forms.noteHelp")}</span>
            </section>

            {/* Where requests land */}
            <section aria-labelledby="f-land" className="grid gap-3">
              <h3 className="text-sm leading-snug font-semibold" id="f-land">
                {t("console.website.forms.landTitle")}
              </h3>
              <ul className="grid gap-1 rounded-[6px] border border-separator bg-surface-secondary p-1.5">
                {(["leads", "board", "kept"] as const).map((k) => (
                  <li className="grid gap-0.5 rounded-field p-2" key={k}>
                    <b className="type-small">{t.dynamic(`console.website.forms.land.${k}`, k)}</b>
                    <span className="type-caption text-muted">
                      {t.dynamic(`console.website.forms.land.${k}Help`, "")}
                    </span>
                  </li>
                ))}
              </ul>
              <Link
                className="type-caption text-link underline-offset-2 hover:underline"
                to="/enrollment/leads"
              >
                {t("console.website.forms.openLeads")}
              </Link>
            </section>

            {/* Tell your staff */}
            <section aria-labelledby="f-staff" className="grid gap-3">
              <h3 className="text-sm leading-snug font-semibold" id="f-staff">
                {t("console.website.forms.staffTitle")}
              </h3>
              <Toggle
                help={t("console.website.forms.noticeHelp")}
                isSelected={draft.staffNotice}
                label={t("console.website.forms.notice")}
                onChange={(v) => set("staffNotice", v)}
              />
              <div className="grid gap-2">
                <Label className="type-small font-medium!">{t("console.website.forms.who")}</Label>
                <Checkbox
                  isDisabled={!draft.staffNotice}
                  isSelected={draft.noticeTeam}
                  onChange={(v) => set("noticeTeam", v)}
                >
                  <Checkbox.Content className="type-small">
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>

                    {t("console.website.forms.teamCount", { n: team.length })}
                  </Checkbox.Content>
                </Checkbox>
                <EntityCombobox
                  multiple
                  emptyLabel={t("console.website.forms.nobodyToAdd")}
                  isDisabled={!draft.staffNotice}
                  label={t("console.website.forms.addSomeone")}
                  options={people.map((p) => ({ id: p.userId, label: p.name }))}
                  selectedOptions={named.map((p) => ({ id: p.userId, label: p.name }))}
                  value={draft.noticeUserIds}
                  onChange={(ids) => set("noticeUserIds", ids.slice(0, 10))}
                />
                <span className="type-caption text-muted">{t("console.website.forms.where")}</span>
              </div>
            </section>
            {save.isError ? (
              <Button variant="ghost" onPress={onSave}>
                {t("console.website.forms.retry")}
              </Button>
            ) : null}
          </div>
        )}
      </EditorDrawer>
    </OverlaySheet>
  );
}
