import {
  ArrowRight,
  Check,
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  Copy,
  TriangleExclamation,
} from "@gravity-ui/icons";
import {
  AlertDialog,
  Button,
  Chip,
  Description,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { DetailDrawer } from "@/components/detail-drawer/detail-drawer";
import { Picker } from "@/components/picker/picker";
import { useI18n } from "@/components/i18n/i18n";
import { moment, shortDay } from "@/functions/website-dates.function";
import { sportLabel, TEMPLATE_SPORTS } from "@/functions/sport-label.function";
import {
  canPublish,
  type PublishPlan,
  type TemplateCard,
  type TemplateChange,
  type TemplateCheck,
  type TemplateVersion,
} from "@/functions/templates-view.function";
import { CORE_LOCALES, WORD_LOCALES, type WordLocale } from "@/functions/words-text.function";
import { dirOfLocale } from "@/functions/words-languages.function";
import { listJoin } from "@/functions/list-join.function";
import { ActionError } from "@/components/ui";

import { ArrowLink } from "./arrow-link";
import { Tag } from "./controls";

/*
 * The overlays of Ops → Website → Templates: publish a version (what changes, the checks, who
 * keeps the old one), the not-ready state (a language is missing: Publish stays off and the gaps
 * are listed), retire (a reason, existing sites keep working), versions of one template, and a
 * copy. Every one names what it does in its button and says what happens to sites that exist.
 */

function CheckLine({ check, template }: { check: TemplateCheck; template: TemplateCard }) {
  const { t, locale } = useI18n();
  const lang = (l: (typeof WORD_LOCALES)[number]) => t(`ops.words.lang.${l}`);
  const ready = check.state === "ready";
  const text = (() => {
    switch (check.code) {
      case "language_gap":
        return t("ops.templates.check.languageGap", {
          language: lang(check.locale),
          phrases: check.phrases,
          titles: check.titles,
        });
      case "languages_optional_gap": {
        const names = check.locales.map(lang);
        return t("ops.templates.check.optionalGaps", {
          names: listJoin(names, locale),
          count: names.length,
        });
      }
      case "languages_ready": {
        const names = check.locales.map(lang);
        return check.locales.length === WORD_LOCALES.length
          ? t("ops.templates.check.allReady")
          : t("ops.templates.check.someReady", {
              names: listJoin(names, locale),
              count: names.length,
            });
      }
      case "limits_ok":
        return t("ops.templates.check.limitsOk");
      case "other":
        return t.dynamic(
          `ops.templates.check.other.${check.name}.${ready ? "ok" : "gap"}`,
          check.name,
        );
      case "limits":
        return t("ops.templates.check.limitsOver", {
          names: listJoin(
            check.names.map((n) => t.dynamic(`ops.templates.word.${n}`, n)),
            locale,
          ),
        });
    }
  })();
  const Icon =
    check.state === "gap"
      ? CircleExclamation
      : check.state === "warning"
        ? TriangleExclamation
        : Check;
  const tone =
    check.state === "ready"
      ? "bg-success-soft text-success"
      : check.state === "warning"
        ? "bg-warning-soft text-warning"
        : "bg-danger-soft text-danger";
  const stateWord =
    check.state === "ready"
      ? "ops.templates.check.stateReady"
      : check.state === "warning"
        ? "ops.templates.check.stateOptional"
        : "ops.templates.check.stateGap";
  return (
    <li className="flex items-center gap-3 type-small">
      <span
        aria-hidden
        className={`grid size-6 shrink-0 place-items-center rounded-control ${tone}`}
      >
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        {text}
        <span className="sr-only">{` (${t(stateWord)})`}</span>
        {check.code === "languages_optional_gap" ? (
          <span className="mt-1 block">
            <ArrowLink to={`/website/words?group=missing&template=${template.id}`}>
              {t("ops.templates.check.openMissing")}
            </ArrowLink>
          </span>
        ) : null}
      </span>
      {check.code === "language_gap" ? (
        <ArrowLink
          className="ms-auto shrink-0 whitespace-nowrap"
          to={`/website/words?group=missing&missingIn=${check.locale}&template=${template.id}`}
        >
          {t("ops.templates.check.openWords", { language: lang(check.locale) })}
        </ArrowLink>
      ) : null}
    </li>
  );
}

function PlanBody({
  plan,
  template,
  note,
  noteMax,
  onNote,
}: {
  plan: PublishPlan;
  template: TemplateCard;
  note: string;
  noteMax: number;
  onNote: (v: string) => void;
}) {
  const { t, format, locale } = useI18n();
  const ok = canPublish(plan);
  const changeText = (c: TemplateChange): string => {
    const names = listJoin(
      (c.names ?? []).map((n) =>
        c.what === "suits" ? sportLabel(n, locale) : t.dynamic(`console.website.kind.${n}`, n),
      ),
      locale,
    );
    const languages = listJoin(
      (c.locales ?? []).map((l) => t(`ops.words.lang.${l}`)),
      locale,
    );
    return t.dynamic(`ops.templates.changeText.${c.what}`, c.what, {
      names,
      languages,
      count: format.number(c.count ?? 0),
    });
  };
  return (
    <>
      {ok ? (
        <>
          <div className="flex items-center justify-between gap-3 type-small">
            <div className="space-y-1">
              <p className="type-caption text-muted">{t("ops.templates.liveNow")}</p>
              <Tag>
                {plan.from === null
                  ? t("ops.templates.neverPublished")
                  : t("ops.templates.versionAt", {
                      version: plan.from,
                      at: shortDay(format, template.at),
                    })}
              </Tag>
            </div>
            <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            <div className="space-y-1 text-end">
              <p className="type-caption text-muted">{t("ops.templates.new")}</p>
              <Chip color="success" size="sm" variant="soft">
                <CircleCheck aria-hidden className="size-3" />
                <Chip.Label>{t("ops.templates.versionNo", { version: plan.to })}</Chip.Label>
              </Chip>
            </div>
          </div>
          {plan.changes.length === 0 ? null : (
            <div className="space-y-2">
              <h3 className="type-small font-semibold">{t("ops.templates.whatChanges")}</h3>
              <ul className="space-y-2">
                {plan.changes.map((c, i) => (
                  <li key={i} className="flex items-start gap-3 type-small">
                    <Tag>{t(`ops.templates.change.${c.kind}`)}</Tag>
                    <span dir="auto">{changeText(c)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : null}
      <ul aria-label={t("ops.templates.checks")} className="space-y-3">
        {plan.checks.map((c, i) => (
          <CheckLine key={i} check={c} template={template} />
        ))}
      </ul>
      {ok ? (
        <>
          <div className="flex items-start gap-3 rounded-control bg-surface-secondary p-3 type-small text-muted">
            <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
            <p>
              {plan.keepers > 0
                ? t("ops.templates.keepers", {
                    count: plan.keepers,
                    from: plan.from ?? 0,
                    to: plan.to,
                  })
                : t("ops.templates.noKeepers", { to: plan.to })}
            </p>
          </div>
          <TextField name="what-changed" value={note} onChange={onNote}>
            <Label>{t("ops.templates.noteLabel")}</Label>
            <TextArea maxLength={noteMax} rows={2} />
            <Description className="sr-only">
              {t("ops.templates.noteHint", { max: noteMax })}
            </Description>
          </TextField>
        </>
      ) : null}
    </>
  );
}

/** Publish a template's draft as the next version (or the not-ready list when a check is a gap). */
export function PublishDrawer({
  template,
  plan,
  isLoading,
  isPending,
  error,
  noteMax,
  onClose,
  onConfirm,
}: {
  template: TemplateCard | null;
  plan: PublishPlan | null;
  isLoading: boolean;
  isPending: boolean;
  error: unknown;
  noteMax: number;
  onClose: () => void;
  onConfirm: (note: string) => void;
}) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  const ok = plan ? canPublish(plan) : false;
  const close = () => {
    setNote("");
    onClose();
  };
  return (
    <DetailDrawer
      eyebrow={t("ops.templates.title")}
      footer={
        <>
          <Button slot="close" variant="ghost" onPress={close}>
            {t("ops.tenants.cancel")}
          </Button>
          <Button
            isDisabled={!ok}
            isPending={isPending}
            variant="primary"
            onPress={() => onConfirm(note.trim())}
          >
            {t("ops.templates.publishVersion", { version: plan?.to ?? "" })}
          </Button>
        </>
      }
      isOpen={template !== null}
      title={
        template
          ? ok || !plan
            ? t("ops.templates.publishTitle", { name: template.name, version: plan?.to ?? "" })
            : t("ops.templates.notReadyTitle", {
                name: template.name,
                version: template.draft ?? "",
              })
          : ""
      }
      onClose={close}
    >
      {isLoading || !plan || !template ? (
        <p className="type-small text-muted" role="status">
          {t("ops.state.loading")}
        </p>
      ) : (
        <>
          {ok ? null : (
            <Chip color="warning" size="sm" variant="soft">
              <TriangleExclamation aria-hidden className="size-3" />
              <Chip.Label>{t("ops.templates.notReady")}</Chip.Label>
            </Chip>
          )}
          <PlanBody
            note={note}
            noteMax={noteMax}
            plan={plan}
            template={template}
            onNote={setNote}
          />
        </>
      )}
      <ActionError error={error} />
    </DetailDrawer>
  );
}

/** Retire: new academies cannot pick it, existing sites keep working; a reason is kept. */
export function RetireDialog({
  template,
  isPending,
  error,
  onClose,
  onConfirm,
}: {
  template: TemplateCard | null;
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const ok = reason.trim().length >= 10;
  const close = () => {
    setReason("");
    setTried(false);
    onClose();
  };
  return (
    <AlertDialog.Backdrop isOpen={template !== null} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="rounded-surface sm:max-w-[480px]">
          {template ? (
            <>
              <AlertDialog.Header>
                <AlertDialog.Heading className="type-small font-semibold">
                  {t("ops.templates.retireTitle", { name: template.name })}
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body className="space-y-3">
                {template.usedBy > 0 ? (
                  <div
                    className="flex items-start gap-3 rounded-control bg-warning-soft p-3 type-small"
                    role="status"
                  >
                    <TriangleExclamation
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-warning"
                    />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        {t("ops.templates.stillUses", { count: template.usedBy })}
                      </p>
                      <p className="text-muted">{t("ops.templates.retireNoChange")}</p>
                    </div>
                  </div>
                ) : (
                  <p className="type-small text-muted">{t("ops.templates.retireNoChange")}</p>
                )}
                <p className="type-caption text-muted">{t("ops.templates.retireRecorded")}</p>
                <TextField
                  isInvalid={tried && !ok}
                  isRequired
                  name="retire-reason"
                  value={reason}
                  onChange={setReason}
                >
                  <Label>{t("ops.templates.reasonRequired")}</Label>
                  <TextArea maxLength={500} rows={2} />
                  <FieldError>{t("ops.detail.reasonShort")}</FieldError>
                </TextField>
                <ActionError error={error} />
              </AlertDialog.Body>
              <AlertDialog.Footer className="justify-between">
                <Button slot="close" variant="ghost">
                  {t("ops.tenants.cancel")}
                </Button>
                <Button
                  isPending={isPending}
                  className="border-danger text-danger"
                  variant="outline"
                  onPress={() => {
                    setTried(true);
                    if (ok) onConfirm(reason.trim());
                  }}
                >
                  {t("ops.templates.retireConfirm")}
                </Button>
              </AlertDialog.Footer>
            </>
          ) : null}
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

/** The versions of one template, each with the academies still on it. */
export function VersionsDrawer({
  template,
  versions,
  isLoading,
  error,
  onClose,
}: {
  template: TemplateCard | null;
  versions: readonly TemplateVersion[] | undefined;
  isLoading: boolean;
  error: unknown;
  onClose: () => void;
}) {
  const { t, format } = useI18n();
  return (
    <DetailDrawer
      eyebrow={template?.name}
      isOpen={template !== null}
      title={t("ops.templates.versions")}
      onClose={onClose}
    >
      {error ? (
        <ActionError error={error} />
      ) : isLoading || !versions ? (
        <p className="type-small text-muted" role="status">
          {t("ops.state.loading")}
        </p>
      ) : (
        <>
          <ul aria-label={t("ops.templates.versions")} className="flex flex-col gap-1">
            {versions.map((v) => (
              <li
                key={v.version}
                className="flex items-center justify-between gap-3 rounded-control px-2 py-2"
              >
                <div className="flex items-center gap-4">
                  <span className="w-8 type-small font-bold tabular-nums">
                    {t("ops.templates.versionNo", { version: v.version })}
                  </span>
                  <div className="type-small">
                    <p>{v.author.name}</p>
                    <p className="type-caption text-muted">
                      {moment(format, v.at, (time) => t("ops.templates.today", { time }))}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="type-small text-muted tabular-nums">
                    {t("ops.templates.academies", { count: v.usedBy })}
                  </span>
                  {v.live ? (
                    <Chip color="success" size="sm" variant="soft">
                      <CircleCheck aria-hidden className="size-3" />
                      <Chip.Label>{t("ops.templates.status.live")}</Chip.Label>
                    </Chip>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          <p className="type-caption text-muted">{t("ops.templates.versionsRule")}</p>
        </>
      )}
    </DetailDrawer>
  );
}

/** Start from a copy: a new draft with a name in each language, the original untouched. */
export function CopyDialog({
  template,
  isPending,
  error,
  onClose,
  onConfirm,
}: {
  template: TemplateCard | null;
  isPending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: (input: { names: Readonly<Record<WordLocale, string>>; sport: string | null }) => void;
}) {
  const { t, locale } = useI18n();
  const [names, setNames] = useState<Partial<Record<WordLocale, string>>>({});
  const [sport, setSport] = useState<string | null | undefined>(undefined);
  const close = () => {
    setNames({});
    setSport(undefined);
    onClose();
  };
  const chosen = sport === undefined ? (template?.sports[0] ?? null) : sport;
  // Each language starts from the source's own name in that language, marked as a copy.
  const typed = (l: WordLocale): string =>
    names[l] ??
    (template?.names[l]
      ? t.dynamic(`ops.templates.copyName.${l}`, "{name}", { name: template.names[l] })
      : "");
  const all = Object.fromEntries(WORD_LOCALES.map((l) => [l, typed(l).trim()])) as Record<
    WordLocale,
    string
  >;
  // English, Arabic and Russian are written here; the other twelve start from the original's own names.
  const complete = CORE_LOCALES.every((l) => all[l] !== "");
  return (
    <AlertDialog.Backdrop isOpen={template !== null} onOpenChange={(o) => (o ? null : close())}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="rounded-surface sm:max-w-[480px]">
          {template ? (
            <>
              <AlertDialog.Header>
                <AlertDialog.Heading className="type-small font-semibold">
                  {t("ops.templates.copyTitle", {
                    name: template.name,
                    version: template.version ?? template.draft ?? "",
                  })}
                </AlertDialog.Heading>
              </AlertDialog.Header>
              <AlertDialog.Body className="space-y-4">
                {CORE_LOCALES.map((l) => (
                  <TextField
                    key={l}
                    isRequired
                    name={`copy-name-${l}`}
                    value={typed(l)}
                    onChange={(v) => setNames((n) => ({ ...n, [l]: v }))}
                  >
                    <Label>
                      {t("ops.templates.copyNameIn", { language: t(`ops.words.lang.${l}`) })}
                    </Label>
                    <Input dir={dirOfLocale(l)} lang={l} maxLength={80} />
                  </TextField>
                ))}
                <p className="type-caption text-muted">
                  {t("ops.templates.copyOthers", {
                    count: WORD_LOCALES.length - CORE_LOCALES.length,
                  })}
                </p>
                <Picker
                  label={t("ops.templates.copySports")}
                  options={TEMPLATE_SPORTS.map((k) => ({ id: k, label: sportLabel(k, locale) }))}
                  value={chosen}
                  onChange={setSport}
                />
                <p className="type-small text-muted">{t("ops.templates.copyNote")}</p>
                <ActionError error={error} />
              </AlertDialog.Body>
              <AlertDialog.Footer className="justify-between">
                <Button slot="close" variant="ghost">
                  {t("ops.tenants.cancel")}
                </Button>
                <Button
                  isDisabled={!complete}
                  isPending={isPending}
                  variant="secondary"
                  onPress={() => onConfirm({ names: all, sport: chosen })}
                >
                  <Copy aria-hidden className="size-4" />
                  {t("ops.templates.makeCopy")}
                </Button>
              </AlertDialog.Footer>
            </>
          ) : null}
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}
