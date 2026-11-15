import { useSiteFormSettings } from "@academorix/api/react";
import {
  SITE_BLOCK_LIMITS,
  SITE_FORM_KINDS,
  type SiteChoice,
  type SiteFormKind,
  type SiteFormSection,
  type SiteLocale,
} from "@academorix/domain";
import { ArrowRight, CircleCheck, Envelope, Gear, PersonsLock, Tray } from "@gravity-ui/icons";
import { Button, Checkbox } from "@heroui/react";
import { createContext, useContext, useMemo } from "react";
import { Link } from "react-router";

import { EnumCombobox } from "@/components/dashboard/pickers";
import { Notice, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { LangText, Segmented, type LangProps } from "./fields";
import { FieldProblem, LastSavedStays, SavedLine, useDraftChoices } from "./panel-bits";

/*
 * The Form section's panel (board EditorSectionForm): what the form does (Book a trial, Register
 * or Enquiry: the same form, the same words and checks as its own page), the branch it is for,
 * the programmes a family can pick (every programme the website shows, or only the ones ticked),
 * the words above the form and the words families read after sending. The block under the fields
 * says where a request goes (Leads, in Enrolment, marked Website), who gets the notice, and for
 * the enquiry form how the family confirms. Branch and programmes are named from the website's
 * own records; the last saved form stays on the website until a problem is fixed.
 */

/** Opens the booking form's settings drawer (the editor provides it). */
export const OpenFormsSettings = createContext<(() => void) | null>(null);

const actionLink =
  "type-caption inline-flex min-h-8 items-center gap-1 justify-self-start font-semibold text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

type Props = LangProps & {
  section: SiteFormSection;
  onChange: (next: SiteFormSection) => void;
  locales: readonly SiteLocale[];
};

const ALL_BRANCHES = "__all";

/** "Every programme the website shows" (no list) or "Only the ones ticked" (a list, never empty). */
type Scope = "every" | "chosen";

export function FormFields({ section: s, onChange, locales: _l, ...lp }: Props) {
  const t = useT();
  const openSettings = useContext(OpenFormsSettings);
  const settings = useSiteFormSettings();
  const branches = useDraftChoices("branches", lp.lang, lp.defaultLocale);
  const offered = settings.data?.programmes ?? [];
  const set = (patch: Partial<SiteFormSection>) => onChange({ ...s, ...patch });

  const scope: Scope = s.programmes ? "chosen" : "every";
  const ticked = useMemo(() => new Set((s.programmes ?? []).map((c) => c.ref)), [s.programmes]);
  const noneTicked = scope === "chosen" && ticked.size === 0;
  const over = (v: SiteFormSection["intro"]) => [...(v?.[lp.defaultLocale] ?? "")].length;
  const tooLong =
    over(s.intro) > SITE_BLOCK_LIMITS.formWords || over(s.doneText) > SITE_BLOCK_LIMITS.formWords;
  // Register on, the academy's registration form off: the page has nothing to hand families to.
  const registerBlocked =
    s.variant === "register" && !!settings.data && !settings.data.registerReady;
  const bad = noneTicked || tooLong || registerBlocked;
  const empty = !s.intro && !s.doneText && !s.branch && !s.programmes && !s.title;
  const branchRef = s.branch?.ref ?? null;
  const branchGone = !!branchRef && !branches.some((b) => b.choice.ref === branchRef);

  const toggle = (ref: string, label: string, on: boolean) => {
    const current = s.programmes ?? [];
    const next: SiteChoice[] = on
      ? current.some((c) => c.ref === ref)
        ? [...current]
        : [...current, { ref, label: { [lp.defaultLocale]: label } }]
      : current.filter((c) => c.ref !== ref);
    set({ programmes: next });
  };

  const named = (settings.data?.settings.noticeUserIds ?? []).flatMap((id) =>
    (settings.data?.people ?? []).filter((p) => p.userId === id).map((p) => p.name),
  );
  const noticeOn = settings.data?.settings.staffNotice ?? true;
  const toTeam = settings.data?.settings.noticeTeam ?? true;
  const who = [...named, ...(toTeam ? [t("console.website.forms.teamName")] : [])];

  return (
    <div className="grid gap-5">
      {empty ? (
        <p className="type-small text-muted">{t("console.website.formPanel.empty")}</p>
      ) : null}

      <Segmented<SiteFormKind>
        fallback="trial"
        label={t("console.website.formPanel.does")}
        options={SITE_FORM_KINDS.map((id) => ({
          id,
          label: t.dynamic(`console.website.blocks.form.kinds.${id}`, id),
        }))}
        value={s.variant}
        onChange={(variant) => set({ variant })}
      />
      {registerBlocked ? (
        <Notice
          actions={
            <Link className={actionLink} to="/settings/forms">
              {t("console.website.formPanel.openSettings")}
              <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
            </Link>
          }
          kind="danger"
        >
          {t("console.website.formPanel.registerNeedsForm")}
        </Notice>
      ) : null}

      <div className="grid gap-1.5">
        <EnumCombobox
          description={t("console.website.formPanel.branchHelp")}
          label={t("console.website.formPanel.branch")}
          options={[
            { id: ALL_BRANCHES, label: t("console.website.formPanel.allBranches") },
            ...branches.map((b) => ({
              id: b.choice.ref,
              label: b.label,
              description: b.address || undefined,
            })),
          ]}
          placeholder={t("console.website.formPanel.branchChoose")}
          value={branchGone ? ALL_BRANCHES : (branchRef ?? ALL_BRANCHES)}
          onChange={(ref) => {
            const found = branches.find((b) => b.choice.ref === ref);
            set({
              branch: found
                ? {
                    ref: found.choice.ref,
                    label: found.choice.label,
                    ...(found.choice.address ? { address: found.choice.address } : {}),
                  }
                : null,
            });
          }}
        />
        {branchGone ? (
          <p className="type-caption text-muted">{t("console.website.formPanel.branchGone")}</p>
        ) : null}
      </div>

      <div className="grid gap-2">
        <EnumCombobox
          label={t("console.website.formPanel.programmes")}
          options={[
            { id: "every", label: t("console.website.formPanel.everyProgramme") },
            { id: "chosen", label: t("console.website.formPanel.onlyTicked") },
          ]}
          value={scope}
          onChange={(v) => set({ programmes: v === "chosen" ? (s.programmes ?? []) : null })}
        />
        {scope === "chosen" ? (
          <div className="grid gap-1.5">
            <span className="type-caption text-muted" role="status">
              {t("console.website.formPanel.ticked", {
                n: offered.filter((p) => ticked.has(p.ref)).length,
                total: offered.length,
              })}
            </span>
            <ul
              aria-label={t("console.website.formPanel.programmes")}
              className="grid gap-1 rounded-surface border border-separator bg-surface p-1.5"
            >
              {offered.map((p) => (
                <li key={p.ref}>
                  <Checkbox
                    className="w-full rounded-control px-1.5 py-1.5"
                    isSelected={ticked.has(p.ref)}
                    onChange={(on) => toggle(p.ref, p.label, on)}
                  >
                    <Checkbox.Content className="flex min-w-0 items-start gap-2">
                      <Checkbox.Control className="mt-0.5">
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <span className="grid min-w-0 gap-0.5">
                        <b className="type-small">{p.label}</b>
                        {p.place ? (
                          <span className="type-caption text-muted">{p.place}</span>
                        ) : null}
                      </span>
                    </Checkbox.Content>
                  </Checkbox>
                </li>
              ))}
              {offered.length === 0 ? (
                <li className="type-caption px-1.5 py-1.5 text-muted">
                  {settings.isPending
                    ? t("console.website.formPanel.loading")
                    : t("console.website.formPanel.noProgrammes")}
                </li>
              ) : null}
            </ul>
            {noneTicked ? (
              <FieldProblem>{t("console.website.formPanel.tickOne")}</FieldProblem>
            ) : null}
          </div>
        ) : null}
      </div>

      <LangText
        {...lp}
        multiline
        isInvalid={over(s.intro) > SITE_BLOCK_LIMITS.formWords}
        label={t("console.website.formPanel.above")}
        maxLength={SITE_BLOCK_LIMITS.formWords}
        placeholder={t("console.website.formPanel.aboveExample")}
        value={s.intro}
        onChange={(intro) => set({ intro })}
      />
      {over(s.intro) > SITE_BLOCK_LIMITS.formWords ? (
        <FieldProblem>
          {t("console.website.formPanel.tooLong", {
            over: over(s.intro) - SITE_BLOCK_LIMITS.formWords,
          })}
        </FieldProblem>
      ) : null}
      <LangText
        {...lp}
        multiline
        isInvalid={over(s.doneText) > SITE_BLOCK_LIMITS.formWords}
        label={t("console.website.formPanel.after")}
        maxLength={SITE_BLOCK_LIMITS.formWords}
        placeholder={t("console.website.formPanel.afterExample")}
        value={s.doneText}
        onChange={(doneText) => set({ doneText })}
      />
      {over(s.doneText) > SITE_BLOCK_LIMITS.formWords ? (
        <FieldProblem>
          {t("console.website.formPanel.tooLong", {
            over: over(s.doneText) - SITE_BLOCK_LIMITS.formWords,
          })}
        </FieldProblem>
      ) : null}

      <ul className="grid gap-3 rounded-surface border border-separator bg-surface p-3">
        <li className="type-caption flex items-start gap-2 text-muted">
          <Tray aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="grid gap-0.5">
            <b className="type-small text-foreground">
              {t("console.website.formPanel.leadsTitle")}
            </b>
            {t("console.website.formPanel.leadsLine")}
          </span>
        </li>
        <li className="type-caption flex items-start gap-2 text-muted">
          <Envelope aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="grid gap-0.5">
            <b className="type-small text-foreground">
              {noticeOn && who.length
                ? t("console.website.formPanel.noticeTo", { who: who.join(", ") })
                : t("console.website.formPanel.noticeOff")}
            </b>
            {noticeOn ? t("console.website.formPanel.noticeLine") : null}
          </span>
        </li>
        {s.variant === "enquiry" ? (
          <li className="type-caption flex items-start gap-2 text-muted">
            <PersonsLock aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className="grid min-w-0 flex-1 gap-0.5">
              <b className="type-small text-foreground">
                {t("console.website.formPanel.enquiryTitle")}
              </b>
              {t("console.website.formPanel.enquiryLine")}
            </span>
            <StatusChip icon={CircleCheck} label={t("console.website.panel.on")} tone="success" />
          </li>
        ) : null}
      </ul>
      <p className="type-caption text-muted">{t("console.website.formPanel.sameAs")}</p>
      {openSettings ? (
        <Button className="justify-self-start" size="sm" variant="secondary" onPress={openSettings}>
          <Gear aria-hidden className="size-4" />
          {t("console.website.formPanel.changeNotices")}
        </Button>
      ) : null}

      {bad ? (
        <LastSavedStays what={t("console.website.formPanel.whatForm")} />
      ) : (
        <SavedLine state={empty ? "nothing" : "saved"} />
      )}
    </div>
  );
}
