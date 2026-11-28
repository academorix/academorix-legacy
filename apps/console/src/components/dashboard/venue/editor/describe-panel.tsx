import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import type { VenueModel } from "@academorix/venue";
import { CircleXmarkFill } from "@gravity-ui/icons";
import { PromptInput } from "@heroui-pro/react/prompt-input";
import { Button, Chip } from "@heroui/react";
import { useMemo, useState } from "react";

import { AiAction } from "@/components/platform/ai-action";
import { AiDraftLabel } from "@/components/platform/ai-draft-label";
import { AiMark } from "@/components/platform/ai-mark";
import { AiThinking } from "@/components/platform/ai-thinking";
import { useI18n, useT } from "@/lib/i18n";

import { DESCRIPTION_MAX, draftReplacesDrawing, draftView, type DraftRow } from "./describe-model";
import { useKindLabel } from "./kind-label";
import { pictureReadiness } from "./picture-draft";
import type { Selection, Underlay } from "./types";
import type { VenueDescribe } from "./use-venue-describe";

/*
 * The "Describe it" tab of the aside (E5). A text area, an example, "Draft it" (the AI action: the lime mark
 * and the slanted speed bars), then the draft beside the drawing: every space with its size, a "Check this"
 * chip on each size or place the description did not state, and "Use this draft" / "Discard". The draft is
 * never on the plan until the person says so. After using it the marked sizes stay listed (each one selects
 * its space on the plan) until Done. Places only: no person is named or drawn.
 *
 * Below the text, "Draw it from the picture" (E6) asks for the same draft from the tracing picture and the scale set
 * on it in the Underlay tab; until both are there it says which step is left.
 */

const PICTURE_HINT_KEY = {
  ready: "console.venueEditor.describe.picture.hint",
  noPicture: "console.venueEditor.describe.picture.needsPicture",
  noScale: "console.venueEditor.describe.picture.needsScale",
} as const satisfies Record<string, AcademorixMessageKey>;

const FIELD_KEY = {
  width: "console.venueEditor.describe.field.width",
  depth: "console.venueEditor.describe.field.depth",
  size: "console.venueEditor.describe.field.size",
  position: "console.venueEditor.describe.field.position",
  level: "console.venueEditor.describe.field.level",
  count: "console.venueEditor.describe.field.count",
  kind: "console.venueEditor.describe.field.kind",
} as const satisfies Record<string, AcademorixMessageKey>;

export function DescribePanel({
  describe,
  model,
  underlay,
  onSelect,
}: {
  describe: VenueDescribe;
  model: VenueModel;
  /** The tracing picture, when there is one (E6 draws from it). */
  underlay: Underlay | null;
  onSelect(s: Selection): void;
}) {
  const t = useT();
  const { formatLocale } = useI18n();
  const kindLabel = useKindLabel();
  const view = useMemo(
    () => (describe.result ? draftView(describe.result) : null),
    [describe.result],
  );
  const metres = useMemo(
    () =>
      new Intl.NumberFormat(formatLocale, {
        style: "unit",
        unit: "meter",
        unitDisplay: "narrow",
        maximumFractionDigits: 1,
      }),
    [formatLocale],
  );
  const size = (s: [number, number]) => `${metres.format(s[0])} × ${metres.format(s[1])}`;
  const fieldWord = (f: string) => t(FIELD_KEY[f as keyof typeof FIELD_KEY] ?? FIELD_KEY.size);
  const placed = new Set(model.spaces.map((s) => s.id));
  const ready = describe.text.trim().length > 0 && !describe.working;
  const pictureState = pictureReadiness(underlay);
  // two steps when the draft would replace a drawing: "Use this draft", then "Replace my drawing"
  const [confirmFor, setConfirmFor] = useState<unknown>(null);
  const replaces = Boolean(describe.result && draftReplacesDrawing(model, describe.result.model));
  const confirming = replaces && confirmFor !== null && confirmFor === describe.result;
  const use = () => {
    if (replaces && !confirming) setConfirmFor(describe.result);
    else describe.apply();
  };

  return (
    <section
      aria-label={t("console.venueEditor.describe.title")}
      className="flex flex-col gap-4 pt-3"
      data-testid="editor-describe"
    >
      <div className="flex flex-col gap-1">
        <h3 className="type-label flex items-center gap-1.5">
          <AiMark size={16} />
          {t("console.venueEditor.describe.title")}
        </h3>
        <p className="type-small text-muted">{t("console.venueEditor.describe.hint")}</p>
      </div>

      <PromptInput
        className="w-full"
        size="sm"
        status={describe.working ? "streaming" : "ready"}
        value={describe.text}
        onSubmit={describe.run}
        onValueChange={describe.setText}
      >
        <PromptInput.Shell>
          <PromptInput.Content>
            <PromptInput.TextArea
              aria-label={t("console.venueEditor.describe.label")}
              data-testid="describe-text"
              maxLength={DESCRIPTION_MAX}
              placeholder={t("console.venueEditor.describe.placeholder")}
            />
          </PromptInput.Content>
          <PromptInput.Toolbar>
            <PromptInput.ToolbarEnd>
              <PromptInput.Send aria-label={t("console.venueEditor.describe.send")} />
            </PromptInput.ToolbarEnd>
          </PromptInput.Toolbar>
        </PromptInput.Shell>
      </PromptInput>
      <p className="type-caption tabular-nums text-muted">
        {t("console.venueEditor.describe.count", {
          n: describe.text.length,
          max: DESCRIPTION_MAX,
        })}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <AiAction
          action={t("console.venueEditor.describe.action")}
          data-testid="describe-run"
          isDisabled={!ready}
          used={describe.result !== null && describe.source === "text"}
          working={describe.working && !describe.pictureWorking}
          onPress={describe.run}
        />
        <Button
          data-testid="describe-example"
          size="sm"
          variant="ghost"
          onPress={() => describe.setText(t("console.venueEditor.describe.example"))}
        >
          {t("console.venueEditor.describe.useExample")}
        </Button>
      </div>

      <div
        className="flex flex-col gap-2 border-t border-separator pt-3"
        data-testid="describe-picture"
      >
        <h4 className="type-label">{t("console.venueEditor.describe.picture.title")}</h4>
        <p className="type-small text-muted" data-testid="describe-picture-hint">
          {t(PICTURE_HINT_KEY[pictureState])}
        </p>
        <AiAction
          action={t("console.venueEditor.describe.picture.action")}
          className="self-start"
          data-testid="describe-picture-run"
          isDisabled={pictureState !== "ready" || describe.working}
          used={describe.result !== null && describe.source === "picture"}
          working={describe.pictureWorking}
          onPress={() => {
            if (underlay) describe.drawFromPicture(underlay);
          }}
        />
      </div>

      {describe.working ? (
        <AiThinking
          label={
            describe.pictureWorking
              ? t("console.venueEditor.describe.picture.thinking")
              : t("console.venueEditor.describe.thinking")
          }
        />
      ) : null}

      {view && describe.result ? (
        <section
          aria-label={t("console.venueEditor.describe.result.title")}
          className="flex flex-col gap-3 rounded-surface border border-separator p-3"
          data-testid="describe-result"
        >
          <div className="flex flex-col gap-1">
            <h4 className="type-label">{t("console.venueEditor.describe.result.title")}</h4>
            <p className="type-small">
              {t("console.venueEditor.describe.result.summary", {
                spaces: view.rows.length,
                buildings: view.buildings,
              })}
            </p>
            <p className="type-small text-muted" data-testid="describe-tocheck">
              {view.toCheck
                ? t("console.venueEditor.describe.result.toCheck", { n: view.toCheck })
                : t("console.venueEditor.describe.result.noneToCheck")}
            </p>
            <AiDraftLabel />
          </div>

          {view.failing.length ? (
            <div className="flex flex-col gap-1" role="status">
              <Chip className="self-start" color="danger" size="sm" variant="soft">
                <Chip.Label>
                  {t("console.venueEditor.level.fail", { n: view.failing.length })}
                </Chip.Label>
              </Chip>
              <ul className="flex flex-col gap-1">
                {view.failing.slice(0, 5).map((m) => (
                  <li key={m} className="flex items-start gap-2 type-small">
                    <CircleXmarkFill aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
                    {m}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <ul className="flex flex-col gap-1" data-testid="describe-rows">
            {view.plot.length ? (
              <li>
                <Row
                  fieldWord={fieldWord}
                  guesses={view.plot}
                  hint={size(describe.result.model.plot.size)}
                  name={t("console.venueEditor.describe.result.plot")}
                />
              </li>
            ) : null}
            {view.rows.map((r) => (
              <li key={r.id}>
                <SpaceRow
                  fieldWord={fieldWord}
                  kindLabel={kindLabel(r.kind)}
                  row={r}
                  size={size(r.size)}
                  onSelect={
                    describe.applied && placed.has(r.id)
                      ? () => onSelect({ type: "space", id: r.id })
                      : undefined
                  }
                />
              </li>
            ))}
          </ul>

          {describe.applied ? (
            <Button
              className="self-start"
              data-testid="describe-done"
              size="sm"
              variant="secondary"
              onPress={describe.discard}
            >
              {t("console.venueEditor.describe.done")}
            </Button>
          ) : (
            <div className="flex flex-col gap-2">
              {replaces || model.buildings.length ? (
                <p
                  className={
                    confirming ? "type-caption text-warning-text" : "type-caption text-muted"
                  }
                  role={confirming ? "alert" : undefined}
                >
                  {t("console.venueEditor.describe.replaces")}{" "}
                  {t("console.venueEditor.describe.keepsLinks")}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  data-testid="describe-use"
                  size="sm"
                  variant={confirming ? "danger" : "primary"}
                  onPress={use}
                >
                  {confirming
                    ? t("console.venueEditor.describe.replaceMine")
                    : t("console.venueEditor.describe.use")}
                </Button>
                {confirming ? (
                  <Button
                    data-testid="describe-keep-mine"
                    size="sm"
                    variant="ghost"
                    onPress={() => setConfirmFor(null)}
                  >
                    {t("console.venueEditor.describe.keepMine")}
                  </Button>
                ) : null}
                <Button
                  data-testid="describe-discard"
                  size="sm"
                  variant="secondary"
                  onPress={describe.discard}
                >
                  {t("console.venueEditor.describe.discard")}
                </Button>
              </div>
            </div>
          )}
        </section>
      ) : null}
    </section>
  );
}

function SpaceRow({
  row,
  kindLabel,
  size,
  fieldWord,
  onSelect,
}: {
  row: DraftRow;
  kindLabel: string;
  size: string;
  fieldWord(f: string): string;
  onSelect?: () => void;
}) {
  const detail = [kindLabel, size, row.where].filter(Boolean).join(" · ");
  const body = <Row fieldWord={fieldWord} guesses={row.guesses} hint={detail} name={row.name} />;
  return onSelect ? (
    <Button
      className="h-auto w-full justify-start py-1.5"
      size="sm"
      variant="ghost"
      onPress={onSelect}
    >
      {body}
    </Button>
  ) : (
    <div className="px-1 py-1.5">{body}</div>
  );
}

function Row({
  name,
  hint,
  guesses,
  fieldWord,
}: {
  name: string;
  hint: string;
  guesses: { field: string; reason: string }[];
  fieldWord(f: string): string;
}) {
  const t = useT();
  return (
    <span className="flex w-full flex-col items-start gap-1 text-start">
      <span className="type-small font-medium">{name}</span>
      <span className="type-caption text-muted">{hint}</span>
      {guesses.map((g) => (
        <span key={g.field} className="flex flex-wrap items-center gap-1.5">
          <Chip color="warning" size="sm" variant="soft">
            <Chip.Label>{t("console.venueEditor.describe.check")}</Chip.Label>
          </Chip>
          <span className="type-caption">
            {fieldWord(g.field)}
            {g.reason ? `: ${g.reason}` : ""}
          </span>
        </span>
      ))}
    </span>
  );
}
