import type { StoryCaptions, StoryDraft } from "@academorix/api";
import {
  useApproveStoryDraft,
  useDiscardStoryDraft,
  useEditStoryDraft,
  useFlag,
  useStoryDrafts,
} from "@academorix/api/react";
import type { PictogramName } from "@academorix/brand/pictograms";
import {
  Button,
  Card,
  Chip,
  Label,
  Radio,
  RadioGroup,
  Switch,
  Tabs,
  TextArea,
  TextField,
} from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform";
import { AiDraftLabel } from "@/components/platform/ai-draft-label";
import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";

import { formatDate } from "../format";
import { PageShell } from "../layout";
import { Pictogram } from "../pictogram";
import { ErrorNote, RowsSkeleton } from "../ui";

/*
 * Community → Story drafts (plan ai-full-scope §17, "Stories" artboard)
 *   /community/story-drafts   the approval queue: branded story drafts from match moments,
 *                             milestones, results, training highlights and the drill of the week
 * Each draft shows its preview (the academy's colours inside the Academorix frame), the consent
 * check (counts only: who was left out for want of photo consent, photos removed), captions in
 * en / ar / ru, the audience (the team or the whole academy) and "save to highlights". Nothing is
 * posted until the team's coach or a media admin approves it here or in the app; the server decides
 * who that is (`canApprove`) and refuses a caption that names the other team or a left-out child.
 */

const LANGS = ["en", "ar", "ru"] as const;
type Lang = (typeof LANGS)[number];

/** Set illustrations → brand pictograms (decorative; the card's words carry the meaning). */
const ILLUSTRATION: Record<string, PictogramName> = {
  pitch_lines: "programme-team",
  whistle: "schedule",
  lineup_board: "coach",
  trophy: "programme-elite",
  medal: "programme-elite",
  stopwatch: "sport-athletics",
  belt: "programme-combat",
  star: "athlete",
  cones: "session",
  camera: "report",
};

const STATUS_COLOR: Record<string, "success" | "warning" | "default"> = {
  approved: "success",
  auto_posted: "success",
  needs_approval: "warning",
};

export function StoryDraftsView() {
  const t = useT();
  const on = useFlag("stories.auto") === true;
  return (
    <PageShell
      variant="document"
      title={t("console.stories.title")}
      description={t("console.stories.description")}
    >
      {on ? <Queue /> : <EmptyState title={t("console.stories.unavailable")} />}
    </PageShell>
  );
}

function Queue() {
  const t = useT();
  const [which, setWhich] = useState<"open" | "decided">("open");
  const q = useStoryDrafts({ status: which });
  return (
    <div className="flex flex-col gap-4">
      <Tabs selectedKey={which} onSelectionChange={(k) => setWhich(k as "open" | "decided")}>
        <Tabs.List aria-label={t("console.stories.filter.label")}>
          <Tabs.Tab id="open">{t("console.stories.filter.open")}</Tabs.Tab>
          <Tabs.Tab id="decided">{t("console.stories.filter.decided")}</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {q.isPending ? (
        <RowsSkeleton rows={3} />
      ) : q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <p className="type-small text-muted">
            {t(q.data.autoPublishScoreCards ? "console.stories.autoOn" : "console.stories.autoOff")}
            {q.data.communityReady ? null : ` ${t("console.stories.communityPending")}`}
          </p>
          {q.data.drafts.length === 0 ? (
            <EmptyState title={t("console.stories.empty")} why={t("console.stories.emptyWhy")} />
          ) : (
            q.data.drafts.map((d) => (
              <DraftCard key={d.id} draft={d} canApprove={q.data.canApprove} />
            ))
          )}
        </>
      )}
    </div>
  );
}

function Preview({ draft }: { draft: StoryDraft }) {
  const t = useT();
  const c = draft.card;
  return (
    <figure
      aria-label={t("console.stories.preview")}
      className="flex aspect-[9/16] w-44 shrink-0 flex-col justify-between rounded-surface border-4 p-3"
      style={{ background: c.colors.background, color: c.colors.ink, borderColor: c.colors.accent }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="type-caption font-semibold">{c.teamName}</span>
        <Pictogram name={ILLUSTRATION[c.illustration] ?? "programme-team"} size={20} />
      </div>
      <div className="flex flex-col items-center gap-1 text-center">
        {c.frame === "victory" ? (
          <span className="type-caption font-semibold uppercase">
            {t("console.stories.victory")}
          </span>
        ) : null}
        {c.score ? (
          <span className="type-display tabular-nums">
            {c.score.ours}–{c.score.theirs}
          </span>
        ) : null}
        {c.label ? <span className="type-small font-semibold">{c.label}</span> : null}
        {c.result ? <span className="type-small">{c.result}</span> : null}
        {c.names.length ? <span className="type-small">{c.names.join(" · ")}</span> : null}
      </div>
      <span className="type-caption opacity-80">
        {t(`console.stories.trigger.${draft.trigger}` as never)}
      </span>
    </figure>
  );
}

function ConsentPanel({ draft }: { draft: StoryDraft }) {
  const t = useT();
  const c = draft.consentCheck;
  return (
    <section aria-label={t("console.stories.consent.title")} className="flex flex-col gap-1">
      <h4 className="type-small font-semibold">{t("console.stories.consent.title")}</h4>
      <ul className="flex flex-col gap-0.5 type-small text-muted">
        {c.tagged ? <li>{t("console.stories.consent.tagged", { count: c.tagged })}</li> : null}
        {c.leftOut ? (
          <li className="text-foreground">
            {t("console.stories.consent.leftOut", { count: c.leftOut })}
          </li>
        ) : (
          <li>{t("console.stories.consent.clear")}</li>
        )}
        {c.droppedMedia ? (
          <li className="text-foreground">
            {t("console.stories.consent.dropped", { count: c.droppedMedia })}
          </li>
        ) : null}
        <li>{t("console.stories.consent.opponent")}</li>
      </ul>
    </section>
  );
}

function DraftCard({ draft, canApprove }: { draft: StoryDraft; canApprove: boolean }) {
  const t = useT();
  const approve = useApproveStoryDraft();
  const discard = useDiscardStoryDraft();
  const edit = useEditStoryDraft();
  const open = canApprove && (draft.status === "needs_approval" || draft.status === "draft");
  const [editing, setEditing] = useState(false);
  const [lang, setLang] = useState<Lang>("en");
  const [captions, setCaptions] = useState<StoryCaptions>(draft.captions);
  const done = (key: string) => ({
    onSuccess: () => notify.success(t(key as never)),
    onError: (e: unknown) => notify.apiError(e),
  });
  return (
    <Card>
      <Card.Header className="flex flex-row items-start justify-between gap-3">
        <div>
          <Card.Title>
            {t(`console.stories.trigger.${draft.trigger}` as never)} · {draft.teamName}
          </Card.Title>
          <Card.Description>
            {formatDate(draft.createdAt)} ·{" "}
            {t("console.stories.expiry", { hours: draft.expiresInHours })}
          </Card.Description>
        </div>
        <Chip size="sm" variant="soft" color={STATUS_COLOR[draft.status] ?? "default"}>
          {t(`console.stories.status.${draft.status}` as never)}
        </Chip>
      </Card.Header>
      <Card.Content className="flex flex-col gap-4 md:flex-row">
        <Preview draft={draft} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <ConsentPanel draft={draft} />
          <section className="flex flex-col gap-2">
            <h4 className="type-small font-semibold">{t("console.stories.captions.title")}</h4>
            <Tabs selectedKey={lang} onSelectionChange={(k) => setLang(k as Lang)}>
              <Tabs.List aria-label={t("console.stories.captions.title")}>
                {LANGS.map((l) => (
                  <Tabs.Tab key={l} id={l}>
                    {t(`console.stories.captions.${l}` as never)}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
              {LANGS.map((l) => (
                <Tabs.Panel key={l} id={l} className="pt-2">
                  {editing ? (
                    <TextField
                      value={captions[l]}
                      onChange={(v) => setCaptions((c) => ({ ...c, [l]: v }))}
                      maxLength={500}
                    >
                      <Label>{t(`console.stories.captions.${l}` as never)}</Label>
                      <TextArea rows={3} dir={l === "ar" ? "rtl" : "ltr"} />
                    </TextField>
                  ) : draft.captions[l] ? (
                    <p className="whitespace-pre-wrap" dir={l === "ar" ? "rtl" : "ltr"}>
                      {draft.captions[l]}
                    </p>
                  ) : (
                    <p className="type-small text-muted">{t("console.stories.captions.empty")}</p>
                  )}
                </Tabs.Panel>
              ))}
            </Tabs>
            {draft.aiGenerated ? <AiDraftLabel /> : null}
          </section>
          <RadioGroup
            isDisabled={!open || edit.isPending}
            orientation="horizontal"
            value={draft.audience}
            onChange={(audience) =>
              edit.mutate(
                { id: draft.id, audience: audience as "team" | "academy" },
                done("console.stories.saved"),
              )
            }
          >
            <Label className="type-small font-semibold">
              {t("console.stories.audience.label")}
            </Label>
            {(["team", "academy"] as const).map((a) => (
              <Radio key={a} value={a}>
                <Radio.Content className="flex items-center gap-2">
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                  <span>{t(`console.stories.audience.${a}`)}</span>
                </Radio.Content>
              </Radio>
            ))}
          </RadioGroup>
          <Switch
            isDisabled={!open || edit.isPending}
            isSelected={draft.saveToHighlights}
            onChange={(on) =>
              edit.mutate({ id: draft.id, saveToHighlights: on }, done("console.stories.saved"))
            }
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("console.stories.highlights")}</Label>
            </Switch.Content>
          </Switch>
          {open ? (
            <div className="flex flex-wrap gap-2">
              {editing ? (
                <>
                  <Button
                    variant="primary"
                    isDisabled={edit.isPending || !captions.en.trim()}
                    onPress={() =>
                      edit.mutate(
                        { id: draft.id, captions },
                        {
                          onSuccess: () => {
                            setEditing(false);
                            notify.success(t("console.stories.saved"));
                          },
                          onError: (e) => notify.apiError(e),
                        },
                      )
                    }
                  >
                    {t("console.stories.save")}
                  </Button>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      setCaptions(draft.captions);
                      setEditing(false);
                    }}
                  >
                    {t("console.stories.cancel")}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="primary"
                    isDisabled={approve.isPending}
                    onPress={() =>
                      approve.mutate({ id: draft.id }, done("console.stories.approved"))
                    }
                  >
                    {t("console.stories.approve")}
                  </Button>
                  <Button variant="secondary" onPress={() => setEditing(true)}>
                    {t("console.stories.edit")}
                  </Button>
                  <Button
                    variant="tertiary"
                    isDisabled={discard.isPending}
                    onPress={() =>
                      discard.mutate({ id: draft.id }, done("console.stories.discarded"))
                    }
                  >
                    {t("console.stories.discard")}
                  </Button>
                </>
              )}
            </div>
          ) : null}
        </div>
      </Card.Content>
    </Card>
  );
}
