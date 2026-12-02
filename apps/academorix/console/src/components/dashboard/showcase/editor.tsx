import type { ShowcasePieceChanges, ShowcasePieceDetail } from "@academorix/api";
import {
  useAddShowcaseSource,
  useDeleteShowcasePiece,
  useRemoveShowcaseSource,
  useRenderShowcasePiece,
  useShowcasePiece,
  useUpdateShowcasePiece,
} from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import { ArrowDown, ArrowUp, TrashBin } from "@gravity-ui/icons";
import { Button, Checkbox, Chip, Input, Label, TextArea, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { ChoiceCards } from "@/components/platform/choice-cards";
import { EmptyState } from "@/components/platform";
import { ShowcaseMediaPicker } from "@/components/platform/files/media-picker";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { SubPageHeader } from "@/components/platform/sub-page-header";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud";
import { EnumCombobox } from "../pickers";
import { ErrorNote, RowsSkeleton } from "../ui";
import { CheckCard, SHOWCASE_PATH, useAthleteNames, useShowcaseWords } from "./shared";

/*
 * /marketing/showcase/:pieceId — the editor (boards ProductionEditor, ProductionCollage,
 * ProductionClip; spec 059). Two panes: what the piece reads on the start side, the live result
 * and the server's check on the end side. Pictures come only through the media picker (the
 * library's consented items; no upload). Who is shown: everyone a picture carries (it can't be
 * removed, only its picture), anyone the Maker adds from the roster, or an explicit "No athletes
 * are shown" (who and when are kept). Words in each language, captions and alt text; the server
 * refuses words that name an athlete, with a count. Save, then Render: the server checks it all
 * again. Changes are kept locally until saved; a stale save answers "reload".
 */

type Draft = {
  title: string;
  layout: string | null;
  languages: string[];
  words: Record<string, string[]>;
  caption: Record<string, string>;
  altText: Record<string, string>;
  athleteIds: string[];
  noAthletesConfirmed: boolean;
};

const LANGS = ["en", "ar", "ru"];
const LAYOUTS = ["four_squares", "one_big_three_small", "strip_of_three"];

const draftOf = (d: ShowcasePieceDetail): Draft => ({
  title: d.piece.title,
  layout: d.piece.layout,
  languages: [...d.piece.languages],
  words: { ...d.piece.words },
  caption: { ...d.piece.caption },
  altText: { ...d.piece.altText },
  athleteIds: [...d.piece.athleteIds],
  noAthletesConfirmed: d.piece.noAthletesConfirmed,
});

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

function LayoutPreview({ layout }: { layout: string }) {
  if (layout === "strip_of_three")
    return (
      <span aria-hidden className="grid h-12 w-16 grid-cols-3 gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="rounded-control bg-surface-tertiary" />
        ))}
      </span>
    );
  if (layout === "one_big_three_small")
    return (
      <span aria-hidden className="grid h-12 w-16 grid-cols-3 grid-rows-3 gap-1">
        <span className="col-span-2 row-span-3 rounded-control bg-surface-tertiary" />
        {[0, 1, 2].map((i) => (
          <span key={i} className="rounded-control bg-surface-tertiary" />
        ))}
      </span>
    );
  return (
    <span aria-hidden className="grid h-12 w-12 grid-cols-2 gap-1">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="rounded-control bg-surface-tertiary" />
      ))}
    </span>
  );
}

/** The live result: the pictures in the layout and the words band, in the language chosen. */
function Preview({
  detail,
  draft,
  lang,
}: {
  detail: ShowcasePieceDetail;
  draft: Draft;
  lang: string;
}) {
  const t = useT();
  const pics = detail.piece.sources.filter((s) => s.thumbnailUrl);
  const [heading = "", line = "", ribbon = ""] = draft.words[lang] ?? [];
  const layout = draft.layout ?? "four_squares";
  const grid =
    detail.piece.kind !== "collage"
      ? "grid-cols-1"
      : layout === "strip_of_three"
        ? "grid-cols-3"
        : layout === "one_big_three_small"
          ? "grid-cols-3 grid-rows-3"
          : "grid-cols-2 grid-rows-2";
  const shown = detail.piece.kind === "collage" ? pics : pics.slice(0, 1);
  return (
    <figure
      aria-label={t("console.showcase.preview.label")}
      className="m-0 overflow-hidden rounded-surface border border-separator bg-surface"
    >
      <div className={`grid aspect-[1080/860] gap-1 bg-surface-tertiary ${grid}`}>
        {shown.length === 0 ? (
          <p className="type-small col-span-full self-center text-center text-muted">
            {t("console.showcase.preview.empty")}
          </p>
        ) : (
          shown.map((s, i) => (
            <img
              key={s.id}
              alt=""
              className={`h-full w-full object-cover ${
                detail.piece.kind === "collage" && layout === "one_big_three_small" && i === 0
                  ? "col-span-2 row-span-3"
                  : ""
              }`}
              src={s.thumbnailUrl ?? undefined}
            />
          ))
        )}
      </div>
      <figcaption
        className="space-y-1 bg-foreground px-5 py-4 text-background"
        dir={lang === "ar" ? "rtl" : "ltr"}
        lang={lang}
      >
        <span aria-hidden className="block h-1 w-12 bg-accent" />
        <span className="type-heading block">
          {heading || t("console.showcase.preview.heading")}
        </span>
        {line ? <span className="type-small block">{line}</span> : null}
        {ribbon ? <span className="type-caption block font-semibold">{ribbon}</span> : null}
      </figcaption>
    </figure>
  );
}

export function ShowcaseEditorView() {
  const t = useT();
  const w = useShowcaseWords();
  const navigate = useNavigate();
  const { pieceId } = useParams();
  const q = useShowcasePiece(pieceId);
  const names = useAthleteNames();
  const update = useUpdateShowcasePiece();
  const add = useAddShowcaseSource();
  const remove = useRemoveShowcaseSource();
  const render = useRenderShowcasePiece();
  const del = useDeleteShowcasePiece();
  const track = useTrack();
  // The Maker's unsaved changes; null = exactly what the server has (derived, never copied).
  const [edits, setDraft] = useState<Draft | null>(null);
  const [lang, setLang] = useState("en");
  const [adding, setAdding] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const detail = q.data;
  const base = useMemo(() => (detail ? draftOf(detail) : null), [detail]);
  const draft = edits ?? base;

  if (q.error)
    return (
      <div className="space-y-4">
        <SubPageHeader fallback={SHOWCASE_PATH} title={t("nav.item.showcase")} />
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
  if (!detail || !draft || !base) return <RowsSkeleton label={t("nav.item.showcase")} rows={6} />;

  const dirty = !same(draft, base);
  const piece = detail.piece;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  // A stale save answers `aborted`: its catalogue sentence says to reload.
  const fail = (e: unknown) => notify.apiError(e);
  const changes = (): ShowcasePieceChanges => ({
    version: piece.version,
    ...(draft.title !== base.title ? { title: draft.title } : {}),
    ...(draft.layout && draft.layout !== base.layout ? { layout: draft.layout } : {}),
    ...(JSON.stringify(draft.languages) !== JSON.stringify(base.languages)
      ? { languages: draft.languages }
      : {}),
    ...(JSON.stringify(draft.words) !== JSON.stringify(base.words) ? { words: draft.words } : {}),
    ...(JSON.stringify(draft.caption) !== JSON.stringify(base.caption)
      ? { caption: draft.caption }
      : {}),
    ...(JSON.stringify(draft.altText) !== JSON.stringify(base.altText)
      ? { altText: draft.altText }
      : {}),
    ...(JSON.stringify(draft.athleteIds) !== JSON.stringify(base.athleteIds)
      ? { athleteIds: draft.athleteIds }
      : {}),
    ...(draft.noAthletesConfirmed !== base.noAthletesConfirmed
      ? { noAthletesConfirmed: draft.noAthletesConfirmed }
      : {}),
  });
  const save = () =>
    update.mutate(
      { id: piece.id, ...changes() },
      {
        onSuccess: () => {
          setDraft(null);
          notify.success(t("console.showcase.saved"));
        },
        onError: fail,
      },
    );
  const reorder = (from: number, to: number) => {
    const ids = piece.sources.map((s) => s.id);
    const [moved] = ids.splice(from, 1);
    if (!moved) return;
    ids.splice(to, 0, moved);
    update.mutate({ id: piece.id, version: piece.version, sourceOrder: ids }, { onError: fail });
  };
  // A picture changes who is shown (its athletes are carried): take that from the server, keep
  // the Maker's other unsaved changes.
  const followPeople = (d: ShowcasePieceDetail) =>
    setDraft((cur) =>
      cur
        ? {
            ...cur,
            athleteIds: [...d.piece.athleteIds],
            noAthletesConfirmed: d.piece.noAthletesConfirmed,
          }
        : null,
    );
  const addPicture = (fileId: string) => {
    setAdding(fileId);
    add.mutate(
      { id: piece.id, fileId },
      { onSuccess: followPeople, onError: fail, onSettled: () => setAdding(null) },
    );
  };
  const removePicture = (sourceId: string) =>
    remove.mutate({ id: piece.id, sourceId }, { onSuccess: followPeople, onError: fail });
  const startRender = () =>
    render.mutate(
      { id: piece.id },
      {
        onSuccess: (r) => {
          track("showcase_render_queued", {
            renders: r.jobs.length,
            pictures: piece.sources.length,
            people: piece.athleteIds.length,
          });
          notify.success(t("console.showcase.render.queued"));
          void navigate(`${SHOWCASE_PATH}/${piece.id}/output`);
        },
        onError: fail,
      },
    );
  const taken = piece.sources.filter((s) => s.takenDown).length;
  const inherited = new Set(piece.inheritedAthleteIds);
  const roster = names.rows
    .filter((r) => !draft.athleteIds.includes(String(r.athlete.id)))
    .map((r) => ({
      id: String(r.athlete.id),
      label: `${r.athlete.firstName} ${r.athlete.lastName}`.trim(),
    }));
  const busy = update.isPending || add.isPending || remove.isPending || render.isPending;

  return (
    <div className="space-y-5" data-testid="showcase-editor">
      <SubPageHeader
        actions={
          <>
            <Button size="sm" variant="danger-soft" onPress={() => setConfirmDelete(true)}>
              <TrashBin aria-hidden className="size-4" />
              {t("console.showcase.delete")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void navigate(`${SHOWCASE_PATH}/${piece.id}/output`)}
            >
              {t("console.showcase.output.open")}
            </Button>
            {dirty ? (
              <Button
                isDisabled={busy || draft.title.trim() === ""}
                size="sm"
                variant="primary"
                onPress={save}
              >
                {t("console.showcase.save")}
              </Button>
            ) : (
              <Button
                isDisabled={busy || !detail.check.ok}
                size="sm"
                variant="primary"
                onPress={startRender}
              >
                {t("console.showcase.render.action")}
              </Button>
            )}
          </>
        }
        fallback={SHOWCASE_PATH}
        title={piece.title}
      />
      <p className="type-small text-muted">
        {w.kind(piece.kind)} · {piece.formats.map(w.format).join(" · ")}
      </p>
      {taken > 0 ? (
        <Notice kind="warning" title={t("console.showcase.takenPicture.title")}>
          {t("console.showcase.takenPicture.body", { count: taken })}
        </Notice>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
        <div className="space-y-6">
          <TextField
            isRequired
            maxLength={80}
            value={draft.title}
            onChange={(v) => set({ title: v })}
          >
            <Label>{t("console.showcase.start.name")}</Label>
            <Input />
          </TextField>

          <section aria-labelledby="sc-pictures" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="type-heading" id="sc-pictures">
                {t("console.showcase.pictures.title", { count: piece.sources.length })}
              </h2>
              <ShowcaseMediaPicker busy={adding} isDisabled={busy} onSelect={addPicture} />
            </div>
            {piece.sources.length === 0 ? (
              <EmptyState
                className="py-6"
                pictogram="message"
                title={t("console.showcase.pictures.empty")}
              />
            ) : (
              <ol className="m-0 list-none space-y-2 p-0">
                {piece.sources.map((s, i) => (
                  <li
                    key={s.id}
                    className="flex items-center gap-3 rounded-surface border border-separator bg-surface p-2"
                  >
                    {s.thumbnailUrl ? (
                      <img
                        alt=""
                        className="size-14 rounded-control object-cover"
                        src={s.thumbnailUrl}
                      />
                    ) : (
                      <span aria-hidden className="size-14 rounded-control bg-surface-tertiary" />
                    )}
                    <span className="type-small min-w-0 flex-1">
                      {s.takenDown
                        ? t("console.showcase.pictures.takenDown")
                        : t("console.showcase.pictures.item", { n: i + 1 })}
                    </span>
                    <Button
                      isIconOnly
                      aria-label={t("console.showcase.pictures.up", { n: i + 1 })}
                      isDisabled={busy || i === 0}
                      size="sm"
                      variant="tertiary"
                      onPress={() => reorder(i, i - 1)}
                    >
                      <ArrowUp aria-hidden className="size-4" />
                    </Button>
                    <Button
                      isIconOnly
                      aria-label={t("console.showcase.pictures.down", { n: i + 1 })}
                      isDisabled={busy || i === piece.sources.length - 1}
                      size="sm"
                      variant="tertiary"
                      onPress={() => reorder(i, i + 1)}
                    >
                      <ArrowDown aria-hidden className="size-4" />
                    </Button>
                    <Button
                      isIconOnly
                      aria-label={t("console.showcase.pictures.remove", { n: i + 1 })}
                      isDisabled={busy}
                      size="sm"
                      variant="danger-soft"
                      onPress={() => removePicture(s.id)}
                    >
                      <TrashBin aria-hidden className="size-4" />
                    </Button>
                  </li>
                ))}
              </ol>
            )}
            <p className="type-caption text-muted">{t("console.showcase.pictures.rule")}</p>
          </section>

          {piece.kind === "collage" ? (
            <section aria-labelledby="sc-layout" className="space-y-3">
              <h2 className="type-heading" id="sc-layout">
                {t("console.showcase.layout.title")}
              </h2>
              <ChoiceCards
                ariaLabel={t("console.showcase.layout.title")}
                options={LAYOUTS.map((l) => ({
                  id: l,
                  label: w.layout(l),
                  preview: <LayoutPreview layout={l} />,
                }))}
                value={draft.layout ?? "four_squares"}
                onChange={(l) => set({ layout: l })}
              />
            </section>
          ) : null}

          <section aria-labelledby="sc-people" className="space-y-3">
            <h2 className="type-heading" id="sc-people">
              {t("console.showcase.people.title")}
            </h2>
            <p className="type-caption text-muted">{t("console.showcase.people.rule")}</p>
            {draft.athleteIds.length === 0 ? null : (
              <ul className="m-0 list-none space-y-2 p-0">
                {draft.athleteIds.map((id) => {
                  const state = detail.athletes.find((a) => a.athleteId === id);
                  const blocked = state?.refusals.flatMap((r) => r.codes) ?? [];
                  return (
                    <li
                      key={id}
                      className="flex flex-wrap items-center gap-2 rounded-surface border border-separator bg-surface p-2"
                    >
                      <span className="type-small min-w-0 flex-1 font-medium">
                        {names.name(id) || t("console.showcase.people.unknown")}
                      </span>
                      {inherited.has(id) ? (
                        <Chip size="sm" variant="soft">
                          <Chip.Label>{t("console.showcase.people.fromPicture")}</Chip.Label>
                        </Chip>
                      ) : null}
                      <Chip color={blocked.length ? "warning" : "success"} size="sm" variant="soft">
                        <Chip.Label>
                          {blocked.length
                            ? w.refusal(blocked[0] ?? "photo_consent", 1)
                            : t("console.showcase.people.agreed")}
                        </Chip.Label>
                      </Chip>
                      {inherited.has(id) ? null : (
                        <Button
                          isIconOnly
                          aria-label={t("console.showcase.people.remove", { name: names.name(id) })}
                          size="sm"
                          variant="tertiary"
                          onPress={() =>
                            set({ athleteIds: draft.athleteIds.filter((x) => x !== id) })
                          }
                        >
                          <TrashBin aria-hidden className="size-4" />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <EnumCombobox
              clearable
              label={t("console.showcase.people.add")}
              options={roster}
              value={null}
              onChange={(id) =>
                id
                  ? set({ athleteIds: [...draft.athleteIds, id], noAthletesConfirmed: false })
                  : undefined
              }
            />
            {draft.athleteIds.length === 0 && piece.inheritedAthleteIds.length === 0 ? (
              <Checkbox
                isSelected={draft.noAthletesConfirmed}
                onChange={(v) => set({ noAthletesConfirmed: v })}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="type-small">{t("console.showcase.people.none")}</span>
                </Checkbox.Content>
              </Checkbox>
            ) : null}
          </section>

          <section aria-labelledby="sc-words" className="space-y-3">
            <h2 className="type-heading" id="sc-words">
              {t("console.showcase.words.title")}
            </h2>
            <div
              className="flex flex-wrap gap-4"
              role="group"
              aria-label={t("console.showcase.words.languages")}
            >
              {LANGS.map((l) => (
                <Checkbox
                  key={l}
                  isDisabled={draft.languages.length === 1 && draft.languages.includes(l)}
                  isSelected={draft.languages.includes(l)}
                  onChange={(v) =>
                    set({
                      languages: v
                        ? LANGS.filter((x) => x === l || draft.languages.includes(x))
                        : draft.languages.filter((x) => x !== l),
                    })
                  }
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span className="type-small" lang={l}>
                      {w.language(l)}
                    </span>
                  </Checkbox.Content>
                </Checkbox>
              ))}
            </div>
            {draft.languages.map((l) => {
              const [heading = "", line = "", ribbon = ""] = draft.words[l] ?? [];
              const setWord = (i: number, v: string) => {
                const next = [heading, line, ribbon];
                next[i] = v;
                set({ words: { ...draft.words, [l]: next } });
              };
              const dir = l === "ar" ? "rtl" : "ltr";
              return (
                <fieldset
                  key={l}
                  className="space-y-3 rounded-surface border border-separator bg-surface p-3"
                  dir={dir}
                  lang={l}
                >
                  <legend className="type-small px-1 font-medium">{w.language(l)}</legend>
                  <TextField maxLength={60} value={heading} onChange={(v) => setWord(0, v)}>
                    <Label>{t("console.showcase.words.heading")}</Label>
                    <Input />
                  </TextField>
                  <TextField maxLength={120} value={line} onChange={(v) => setWord(1, v)}>
                    <Label>{t("console.showcase.words.line")}</Label>
                    <Input />
                  </TextField>
                  <TextField maxLength={60} value={ribbon} onChange={(v) => setWord(2, v)}>
                    <Label>{t("console.showcase.words.ribbon")}</Label>
                    <Input />
                  </TextField>
                  <div className="space-y-1">
                    <Label>{t("console.showcase.words.caption")}</Label>
                    <TextArea
                      aria-label={`${t("console.showcase.words.caption")} · ${w.language(l)}`}
                      maxLength={500}
                      value={draft.caption[l] ?? ""}
                      onChange={(e) => set({ caption: { ...draft.caption, [l]: e.target.value } })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("console.showcase.words.alt")}</Label>
                    <TextArea
                      aria-label={`${t("console.showcase.words.alt")} · ${w.language(l)}`}
                      maxLength={300}
                      value={draft.altText[l] ?? ""}
                      onChange={(e) => set({ altText: { ...draft.altText, [l]: e.target.value } })}
                    />
                    <p className="type-caption text-muted">{t("console.showcase.words.altHint")}</p>
                  </div>
                </fieldset>
              );
            })}
            <p className="type-caption text-muted">{t("console.showcase.names.rule")}</p>
          </section>

          <section aria-labelledby="sc-where" className="space-y-2">
            <h2 className="type-heading" id="sc-where">
              {t("console.showcase.where.goes")}
            </h2>
            <p className="type-small">{t("console.showcase.where.community")}</p>
            {detail.websiteEnabled ? null : (
              <p className="type-caption text-muted">{t("console.showcase.refusal.websiteOff")}</p>
            )}
            <p className="type-caption text-muted">{t("console.showcase.where.never")}</p>
          </section>
        </div>

        <aside
          aria-label={t("console.showcase.preview.label")}
          className="space-y-4 lg:sticky lg:top-4 lg:self-start"
        >
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={t("console.showcase.preview.language")}
          >
            {draft.languages.map((l) => (
              <Button
                key={l}
                aria-pressed={lang === l}
                size="sm"
                variant={lang === l ? "secondary" : "tertiary"}
                onPress={() => setLang(l)}
              >
                <span lang={l}>{w.language(l)}</span>
              </Button>
            ))}
          </div>
          <Preview
            detail={detail}
            draft={draft}
            lang={draft.languages.includes(lang) ? lang : (draft.languages[0] ?? "en")}
          />
          <CheckCard check={detail.check} people={draft.athleteIds.length} />
          {dirty ? (
            <p className="type-caption text-muted">{t("console.showcase.saveFirst")}</p>
          ) : null}
          {!detail.videoRenderer && piece.kind === "clip" ? (
            <Notice kind="info" title={t("console.showcase.kind.clip")}>
              {t("console.showcase.refusal.videoOff")}
            </Notice>
          ) : null}
        </aside>
      </div>
      <ConfirmDialog
        isOpen={confirmDelete}
        spec={{
          title: t("console.showcase.deleteTitle"),
          body: t("console.showcase.deleteBody"),
          confirmLabel: t("console.showcase.delete"),
          tone: "danger",
        }}
        onConfirm={() =>
          del.mutateAsync({ id: piece.id }).then(
            () => void navigate(SHOWCASE_PATH),
            (e: unknown) => fail(e),
          )
        }
        onOpenChange={setConfirmDelete}
      />
    </div>
  );
}
