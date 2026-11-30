import {
  SITE_BLOCK_LIMITS,
  openDayState,
  type SiteChoice,
  type SiteLink,
  type SiteLocale,
  type SiteOpenDaySection,
} from "@academorix/domain";
import { CircleInfo } from "@gravity-ui/icons";
import { useState } from "react";

import { ClockField } from "@/components/platform/clock-field";
import { DayField } from "@/components/platform/day-field";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { Notice } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { openDayProblems } from "./openday-model";
import { DUBAI_OFFSET, DubaiDateTimeField, dubaiShort } from "./dubai-time";
import { LangText, LinkFields, type LangProps } from "./fields";
import {
  FieldProblem,
  FieldWarning,
  LastSavedStays,
  SavedLine,
  StatusRow,
  useDraftChoices,
} from "./panel-bits";

/*
 * The open day banner's panel (board EditorSectionOpenDay): the title, the day with its start and
 * end in Dubai time (UTC+4), the place (one of the branches the website shows, with the words the
 * academy typed for it), the button (its words and where it opens) and the window the banner shows
 * in (from now until the end of the day, or the two instants typed). The banner hides itself when
 * it ends; the section stays here and the date can be changed to bring it back. The editor's save
 * refuses an end that is not after the start; the day that has passed is flagged, not refused (an
 * ended banner is a saved state).
 */

type Props = LangProps & {
  section: SiteOpenDaySection;
  onChange: (next: SiteOpenDaySection) => void;
  locales: readonly SiteLocale[];
};

export function OpenDayFields({ section: s, onChange, locales: _l, ...lp }: Props) {
  const t = useT();
  const [now] = useState(() => Date.now());
  const branches = useDraftChoices("branches", lp.lang, lp.defaultLocale);
  const set = (patch: Partial<SiteOpenDaySection>) => onChange({ ...s, ...patch });
  const state = openDayState(s, now);
  const problems = openDayProblems(s, now);
  const empty = !s.date && !Object.values(s.title ?? {}).some((v) => v?.trim());
  const bad = problems.endBeforeStart || problems.untilBeforeFrom;
  const placeRef = s.branch?.ref ?? null;
  const placeGone = !!placeRef && !branches.some((b) => b.choice.ref === placeRef);

  // The button is written here and only joins the banner once it is whole (words in the default
  // language and an address): a half-written button would stop the draft from saving.
  const [button, setButton] = useState<SiteLink>(() => s.cta ?? { label: {}, href: "" });
  const commitButton = (next: SiteLink) => {
    setButton(next);
    const whole = next.href.trim() !== "" && !!next.label[lp.defaultLocale]?.trim();
    set({ cta: whole ? next : null });
  };

  return (
    <div className="grid gap-5">
      {empty ? <Notice kind="info">{t("console.website.openDay.empty")}</Notice> : null}
      {!empty && state === "ended" && !bad ? (
        <StatusRow
          chip={null}
          detail={t("console.website.openDay.endedDetail")}
          title={t("console.website.openDay.endedTitle", {
            at: s.showUntil ? dubaiShort(s.showUntil) : s.date,
          })}
        />
      ) : null}

      <LangText
        {...lp}
        isRequired
        label={t("console.settings.website.title")}
        maxLength={SITE_BLOCK_LIMITS.openDayTitle}
        placeholder={t("console.website.openDay.titleExample")}
        value={s.title}
        onChange={(title) => set({ title })}
      />

      <fieldset className="grid gap-3">
        <legend className="type-small mb-2 font-medium!">
          {t("console.website.openDay.when", { offset: DUBAI_OFFSET })}
        </legend>
        <DayField
          isRequired
          label={t("console.website.openDay.day")}
          value={s.date}
          onChange={(date) => set({ date })}
        />
        {problems.past ? (
          <FieldWarning>{t("console.website.openDay.pastWarning")}</FieldWarning>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <ClockField
            isInvalid={problems.endBeforeStart ? false : undefined}
            label={t("console.website.openDay.starts")}
            value={s.startTime ?? ""}
            onChange={(v) => set({ startTime: v || null })}
          />
          <ClockField
            isInvalid={problems.endBeforeStart}
            label={t("console.website.openDay.ends")}
            value={s.endTime ?? ""}
            onChange={(v) => set({ endTime: v || null })}
          />
        </div>
        {problems.endBeforeStart ? (
          <FieldProblem>{t("console.website.openDay.endBeforeStart")}</FieldProblem>
        ) : null}
      </fieldset>

      <div className="grid gap-1.5">
        <EnumCombobox
          clearable
          description={
            branches.length
              ? t("console.website.openDay.placeHelp")
              : t("console.website.openDay.placeNone")
          }
          emptyLabel={t("console.website.openDay.placeNone")}
          label={t("console.website.openDay.place")}
          options={branches.map((b) => ({
            id: b.choice.ref,
            label: b.label,
            description: b.address || undefined,
          }))}
          placeholder={t("console.website.openDay.placeChoose")}
          value={placeGone ? null : placeRef}
          onChange={(ref) => {
            const found = branches.find((b) => b.choice.ref === ref);
            const branch: SiteChoice | null = found
              ? {
                  ref: found.choice.ref,
                  label: found.choice.label,
                  ...(found.choice.address ? { address: found.choice.address } : {}),
                }
              : null;
            set({ branch });
          }}
        />
        {placeGone ? (
          <p className="type-caption flex items-start gap-1.5 text-muted">
            <CircleInfo aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t("console.website.openDay.placeGone")}
          </p>
        ) : null}
      </div>

      <LinkFields
        {...lp}
        labelText={t("console.website.openDay.buttonLabel")}
        link={button}
        opensLabel={t("console.website.openDay.opens")}
        onChange={commitButton}
      />

      <div className="grid grid-cols-2 gap-3">
        <DubaiDateTimeField
          help={s.showFrom ? undefined : t("console.website.openDay.fromEmpty")}
          label={t("console.website.openDay.showFrom")}
          value={s.showFrom}
          onChange={(showFrom) => set({ showFrom })}
        />
        <DubaiDateTimeField
          help={s.showUntil ? undefined : t("console.website.openDay.untilEmpty")}
          invalid={problems.untilBeforeFrom}
          label={t("console.website.openDay.showUntil")}
          value={s.showUntil}
          onChange={(showUntil) => set({ showUntil })}
        />
      </div>
      {problems.untilBeforeFrom ? (
        <FieldProblem>{t("console.website.openDay.untilBeforeFrom")}</FieldProblem>
      ) : null}

      {bad ? (
        <LastSavedStays what={t("console.website.openDay.whatBanner")} />
      ) : state === "ended" && !empty ? (
        <>
          <Notice kind="info">{t("console.website.openDay.endedHelp")}</Notice>
          <SavedLine state="saved" />
        </>
      ) : empty ? (
        <SavedLine state="nothing" />
      ) : (
        <>
          <p className="type-caption text-muted">{t("console.website.openDay.leaves")}</p>
          <SavedLine state="saved" />
        </>
      )}
    </div>
  );
}
