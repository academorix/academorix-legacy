import {
  useAdminEvents,
  useAdminPlans,
  useAdminStructure,
  useAdminTeams,
} from "@academorix/api/react";
import {
  SITE_GROUP_FLOOR,
  SITE_LIMITS,
  SITE_V2_LIMITS,
  type SiteChoice,
  type SiteLocale,
} from "@academorix/domain";
import { ArrowDown, ArrowUp, TrashBin, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useMemo, useState } from "react";

import { formatDateTime } from "@/components/dashboard/format";
import { EntityCombobox } from "@/components/dashboard/pickers";
import { ErrorNote } from "@/components/dashboard/ui";
import { Notice } from "@/components/platform";
import { useT } from "@/lib/i18n";
import { usePriceText } from "@/lib/price";

import { FieldGroup, LangText } from "./fields";
import {
  addChoice,
  branchOptions,
  CHOICE_FIELDS,
  CHOICE_SOURCE,
  moveChoice,
  planOptions,
  removeChoice,
  setChoiceText,
  teamOptions,
  trialOptions,
  type ChoiceField,
  type ChoiceOption,
} from "./live-choices";
import type { LiveItemsProps } from "./slot-types";

/*
 * The `LiveItems` slot (plan sites-builder-2026-11-12 §3 "Pickers", review F1 / F6): the records a
 * live section shows, chosen one by one through a searchable picker. Each picker lists records
 * through the OWNING service's own console endpoint — teams from tenancy, trial sessions from
 * scheduling, plans from commerce, branches from the structure — so it offers only what this
 * person may read; the server re-checks every choice on save. A chosen record gets a public label
 * per language, typed by the academy and prefilled with nothing; the staff's own name for it
 * shows beside it here, in the editor only, and is never sent to the site.
 */

export function LiveItems(props: LiveItemsProps) {
  switch (CHOICE_SOURCE[props.section.kind]) {
    case "team":
      return <TeamChoices {...props} />;
    case "trial":
      return <TrialChoices {...props} />;
    case "plan":
      // The server says who may price plans (`canShowFees`); without it, nothing is listed.
      return props.canShowFees ? <PlanChoices {...props} /> : <NoPlanAccess {...props} />;
    case "branch":
      return <BranchChoices {...props} />;
  }
}

function TeamChoices(props: LiveItemsProps) {
  const q = useAdminTeams();
  const options = useMemo(() => (q.data ? teamOptions(q.data, SITE_GROUP_FLOOR) : []), [q.data]);
  return <ChoiceEditor {...props} options={options} query={q} />;
}

/** How far ahead trial sessions are offered (the public list shows only those still to come). */
const TRIAL_WINDOW_DAYS = 180;

function TrialChoices(props: LiveItemsProps) {
  // One window per mount, so the query key stays put while the editor is open.
  const [range] = useState(() => {
    const from = new Date();
    const to = new Date(from.getTime() + TRIAL_WINDOW_DAYS * 86_400_000);
    return { from: from.toISOString(), to: to.toISOString(), now: from.getTime() };
  });
  const q = useAdminEvents({ from: range.from, to: range.to, kind: "trial" });
  const options = useMemo(
    () => (q.data ? trialOptions(q.data, range.now, formatDateTime) : []),
    [q.data, range.now],
  );
  return <ChoiceEditor {...props} options={options} query={q} />;
}

function PlanChoices(props: LiveItemsProps) {
  const q = useAdminPlans();
  const price = usePriceText();
  const options = useMemo(
    () =>
      q.data
        ? planOptions(
            q.data.filter((p) => p.active),
            price,
          )
        : [],
    [q.data, price],
  );
  return <ChoiceEditor {...props} options={options} query={q} />;
}

function BranchChoices(props: LiveItemsProps) {
  const q = useAdminStructure();
  const options = useMemo(() => (q.data ? branchOptions(q.data) : []), [q.data]);
  return <ChoiceEditor {...props} options={options} query={q} />;
}

/** Fees without plan-read: no list is asked for; what is chosen shows by its public name only. */
function NoPlanAccess({ section, lang, defaultLocale }: LiveItemsProps) {
  const t = useT();
  return (
    <div className="grid gap-2">
      <Notice kind="info">{t("console.website.live.feesNeedPermission")}</Notice>
      {section.items.length ? (
        <ul className="type-small grid list-disc gap-1 ps-5">
          {section.items.map((c) => (
            <li key={c.ref}>
              <bdi dir="auto">
                {c.label[lang] || c.label[defaultLocale] || t("console.website.choice.untitled")}
              </bdi>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

interface ListQuery {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

/** The picker, then each chosen record with its public words. */
function ChoiceEditor({
  section,
  onChange,
  lang,
  defaultLocale,
  options,
  query,
}: LiveItemsProps & { options: readonly ChoiceOption[]; query: ListQuery }) {
  const t = useT();
  const source = CHOICE_SOURCE[section.kind];
  const items = section.items;
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const chosen = new Set(items.map((c) => c.ref));
  const full = items.length >= SITE_V2_LIMITS.choices;
  const set = (next: SiteChoice[]) => onChange({ ...section, items: next });
  // Teams and branches are the academy's own level words (renamed per academy), never ours.
  const pickerLabel =
    source === "team" || source === "branch"
      ? t("console.website.choice.addLevel", { level: t.dynamic(`scope.${source}.one`, source) })
      : t.dynamic(`console.website.choice.add.${source}`, source);

  const pickerOptions = options
    .filter((o) => !chosen.has(o.id))
    .map((o) => ({
      id: o.id,
      label: o.name,
      description:
        o.blocked === "small"
          ? [o.detail, t("console.website.choice.tooSmall", { count: SITE_GROUP_FLOOR })]
              .filter(Boolean)
              .join(" · ")
          : o.detail || undefined,
      isDisabled: o.blocked !== null,
    }));

  return (
    <div className="grid gap-3">
      {query.isError ? (
        <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <EntityCombobox
          description={
            full
              ? t("console.website.field.atMost", { count: SITE_V2_LIMITS.choices })
              : t("console.website.choice.addHelp")
          }
          emptyLabel={t("console.website.choice.none")}
          isDisabled={full}
          isLoading={query.isPending}
          label={pickerLabel}
          options={pickerOptions}
          value={null}
          onChange={(id) => {
            if (id) set(addChoice(items, id, SITE_V2_LIMITS.choices));
          }}
        />
      )}
      {items.map((c, i) => (
        <ChosenItem
          key={c.ref}
          choice={c}
          defaultLocale={defaultLocale}
          fields={CHOICE_FIELDS[section.kind]}
          first={i === 0}
          index={i}
          internal={byId.get(c.ref) ?? null}
          items={items}
          last={i === items.length - 1}
          lang={lang}
          listLoaded={!query.isPending && !query.isError}
          onChange={set}
        />
      ))}
    </div>
  );
}

const FIELD_LIMIT: Record<ChoiceField, number> = {
  description: SITE_LIMITS.title * 3,
  place: SITE_LIMITS.title,
  address: SITE_LIMITS.title * 2,
};

/** One chosen record: its staff name (editor only), the public label, its own fields. */
function ChosenItem({
  choice: c,
  items,
  index,
  first,
  last,
  internal,
  listLoaded,
  fields,
  lang,
  defaultLocale,
  onChange,
}: {
  choice: SiteChoice;
  items: readonly SiteChoice[];
  index: number;
  first: boolean;
  last: boolean;
  internal: ChoiceOption | null;
  listLoaded: boolean;
  fields: readonly ChoiceField[];
  lang: SiteLocale;
  defaultLocale: SiteLocale;
  onChange: (next: SiteChoice[]) => void;
}) {
  const t = useT();
  const lp = { lang, defaultLocale };
  const title =
    c.label[lang] ||
    c.label[defaultLocale] ||
    t("console.website.choice.numbered", { n: index + 1 });
  return (
    <FieldGroup
      actions={
        <div className="flex shrink-0 gap-1">
          <Button
            isIconOnly
            aria-label={t("console.settings.website.moveUp", { name: title })}
            isDisabled={first}
            size="sm"
            variant="ghost"
            onPress={() => onChange(moveChoice(items, c.ref, -1))}
          >
            <ArrowUp aria-hidden />
          </Button>
          <Button
            isIconOnly
            aria-label={t("console.settings.website.moveDown", { name: title })}
            isDisabled={last}
            size="sm"
            variant="ghost"
            onPress={() => onChange(moveChoice(items, c.ref, 1))}
          >
            <ArrowDown aria-hidden />
          </Button>
          <Button
            isIconOnly
            aria-label={t("console.settings.website.remove", { name: title })}
            size="sm"
            variant="ghost"
            onPress={() => onChange(removeChoice(items, c.ref))}
          >
            <TrashBin aria-hidden />
          </Button>
        </div>
      }
      title={title}
    >
      {internal ? (
        <p className="type-small text-muted">
          {t("console.website.choice.internal")}{" "}
          <bdi className="font-medium text-foreground" dir="auto">
            {internal.name}
          </bdi>
          {internal.detail ? ` · ${internal.detail}` : ""}
        </p>
      ) : listLoaded ? (
        // Archived, past, retired, or outside what this person can see: it stays chosen (someone
        // else may see it) but the site leaves it out; say so instead of naming it.
        <p className="type-small flex gap-1.5 text-muted">
          <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t("console.website.choice.missing")}
        </p>
      ) : null}
      <LangText
        {...lp}
        isRequired
        help={t("console.website.choice.labelHelp")}
        label={t("console.website.choice.label")}
        maxLength={SITE_LIMITS.title}
        value={c.label}
        onChange={(v) => onChange(setChoiceText(items, c.ref, "label", lang, v[lang] ?? ""))}
      />
      {fields.map((f) => (
        <LangText
          key={f}
          {...lp}
          help={t.dynamic(`console.website.choice.${f}Help`, f)}
          label={t.dynamic(`console.website.choice.${f}`, f)}
          maxLength={FIELD_LIMIT[f]}
          multiline={f !== "place"}
          value={c[f]}
          onChange={(v) => onChange(setChoiceText(items, c.ref, f, lang, v[lang] ?? ""))}
        />
      ))}
    </FieldGroup>
  );
}
