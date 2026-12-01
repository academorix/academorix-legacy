import {
  FORM_SUBMIT_TARGETS,
  isApiError,
  type FormDocument,
  type FormFieldDoc,
  type FormFieldKind,
  type FormRuleOp,
  type FormSubmitTarget,
} from "@academorix/api";
import {
  useAssignForm,
  useDiscardFormDraft,
  useFormDraft,
  useForms,
  usePublishedForm,
  usePublishForm,
  useSaveFormDraft,
} from "@academorix/api/react";
import { localize } from "@academorix/forms/stored";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Bars, Plus, TrashBin } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { DRAG_HANDLE_DRAGGING, DRAG_HANDLE_STATES } from "@/components/platform/drag-handle";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { notify } from "@/components/platform";
import { useI18n } from "@/components/i18n/i18n";

import { Bound } from "#components/dashboard/commerce/kit";
import { ConfirmDialog, type FieldValue, type FormField, type FormValues } from "#components/dashboard/crud/index";
import { OverlayForm, OverlaySheet, ResourceDrawer } from "#components/dashboard/drawer/index";
import { ErrorNote, FormSkeleton } from "#components/dashboard/ui";
import { SettingsCard, SettingsPage, SettingsRow, SettingsRows } from "../kit";
import {
  FIELD_KINDS,
  FORM_KEY,
  addField,
  addSection,
  blankForm,
  checkDocument,
  earlierFields,
  editLanguage,
  hasOptions,
  moveField,
  optionsFromLines,
  removeField,
  removeSection,
  renameField,
  setText,
  updateField,
} from "./forms-model";
import { StoredFormView } from "./stored-form-view";

/*
 * Settings → Forms (row 12.37, ADR 0027): the academy's own registration and enrolment forms.
 * /settings/forms lists them; /settings/forms/:key edits the open draft (sections, fields
 * reordered by drag or keyboard, one-comparison visibility rules), previews it with the shared
 * renderer and publishes it. Publishing makes a new version; earlier versions stay readable for
 * the submissions made against them. Owners / admins only — the server checks
 * `settings.tenant.view` / `.edit`.
 */

type Translate = ReturnType<typeof useI18n>["t"];

const targetOptions = (t: Translate) =>
  FORM_SUBMIT_TARGETS.map((id) => ({ id, label: t(`console.settings.forms.target.${id}`) }));

/** Targets whose flow asks an assigned form today (the family's registration / enrolment request). */
const ASSIGNABLE: readonly FormSubmitTarget[] = ["people.registration"];
const NO_FORM = "__none";

export function FormsSettingsPage() {
  const { t, locale, formatLocale } = useI18n();
  const forms = useForms();
  const [creating, setCreating] = useState(false);
  const locales = [editLanguage(locale), "en"];
  const dateTime = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" });

  return (
    <SettingsPage
      actions={
        <Button size="sm" onPress={() => setCreating(true)}>
          <Plus aria-hidden className="size-4" />
          {t("console.settings.forms.new")}
        </Button>
      }
      description={t("settings.item.forms.description")}
      itemId="forms"
      title={t("settings.item.forms")}
    >
      {forms.isError ? (
        <ErrorNote error={forms.error} onRetry={() => void forms.refetch()} />
      ) : (
        <SettingsCard
          flush
          helper={t("console.settings.forms.listHelper")}
          title={t("console.settings.forms.list")}
        >
          {forms.data && forms.data.items.length === 0 ? (
            <p className="type-small px-4 py-4 text-muted sm:px-5">
              {t("console.settings.forms.none")}
            </p>
          ) : (
            <SettingsRows>
              {(forms.data?.items ?? []).map((f) => (
                <SettingsRow
                  key={f.key}
                  description={t(`console.settings.forms.target.${f.submitTarget}`)}
                  label={localize(f.title, locales) ?? f.key}
                  to={`/settings/forms/${f.key}`}
                  value={
                    f.draftVersion !== null
                      ? t("console.settings.forms.draftOf", { version: f.draftVersion })
                      : f.publishedVersion !== null && f.publishedAt
                        ? t("console.settings.forms.publishedOn", {
                            version: f.publishedVersion,
                            date: dateTime.format(new Date(f.publishedAt)),
                          })
                        : undefined
                  }
                />
              ))}
            </SettingsRows>
          )}
        </SettingsCard>
      )}
      {forms.data ? (
        <SettingsCard
          helper={t("console.settings.forms.useHelper")}
          title={t("console.settings.forms.use")}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {ASSIGNABLE.map((target) => (
              <AssignField
                key={target}
                assigned={forms.data.assignments.find((a) => a.target === target)?.formKey ?? null}
                choices={forms.data.items
                  .filter((f) => f.submitTarget === target && f.publishedVersion !== null)
                  .map((f) => ({ id: f.key, label: localize(f.title, locales) ?? f.key }))}
                t={t}
                target={target}
              />
            ))}
          </div>
        </SettingsCard>
      ) : null}
      <OverlaySheet
        ariaLabel={t("console.settings.forms.new")}
        isOpen={creating}
        size="md"
        onOpenChange={(open) => {
          if (!open) setCreating(false);
        }}
      >
        {creating ? (
          <NewFormDrawer
            existing={(forms.data?.items ?? []).map((f) => f.key)}
            lang={editLanguage(locale)}
            t={t}
            onDone={() => setCreating(false)}
          />
        ) : null}
      </OverlaySheet>
    </SettingsPage>
  );
}

/** Which published form a flow asks; "Standard questions only" removes the assignment. */
function AssignField({
  target,
  assigned,
  choices,
  t,
}: {
  target: FormSubmitTarget;
  assigned: string | null;
  choices: { id: string; label: string }[];
  t: Translate;
}) {
  const assign = useAssignForm();
  return (
    <Bound
      field={{
        name: `use-${target}`,
        label: t(`console.settings.forms.target.${target}`),
        description: choices.length ? undefined : t("console.settings.forms.useNoneYet"),
        kind: "select",
        options: [{ id: NO_FORM, label: t("console.settings.forms.useStandard") }, ...choices],
      }}
      value={assigned ?? NO_FORM}
      onChange={(v) => {
        const formKey = !v || v === NO_FORM ? null : String(v);
        if (formKey === assigned) return;
        assign.mutate(
          { target, formKey },
          {
            onSuccess: () => notify.success(t("console.settings.forms.useSaved")),
            onError: (e) => notify.apiError(e),
          },
        );
      }}
    />
  );
}

function NewFormDrawer({
  existing,
  lang,
  t,
  onDone,
}: {
  existing: readonly string[];
  lang: string;
  t: Translate;
  onDone: () => void;
}) {
  const save = useSaveFormDraft();
  const navigate = useNavigate();
  const [values, setValues] = useState<FormValues>({
    key: "",
    title: "",
    target: "people.registration",
  });
  const [refused, setRefused] = useState<string | null>(null);
  const key = String(values.key ?? "").trim();
  const keyError = !key
    ? null
    : !FORM_KEY.test(key)
      ? t("console.settings.forms.keyInvalid")
      : existing.includes(key)
        ? t("console.settings.forms.keyTaken")
        : null;
  const ready = !!key && !keyError && String(values.title ?? "").trim().length > 0;
  const id = "new-form";
  const fields: FormField<FormValues>[] = [
    { name: "title", label: t("console.settings.forms.title"), kind: "text", required: true },
    {
      name: "key",
      label: t("console.settings.forms.key"),
      description: t("console.settings.forms.keyHint"),
      kind: "text",
      required: true,
    },
    {
      name: "target",
      label: t("console.settings.forms.targetLabel"),
      description: t("console.settings.forms.targetHint"),
      kind: "select",
      required: true,
      options: targetOptions(t),
    },
  ];

  return (
    <ResourceDrawer
      primary={{ label: t("console.settings.forms.create"), form: id, isDisabled: !ready }}
      subtitle={t("console.settings.forms.newSubtitle")}
      title={t("console.settings.forms.new")}
    >
      <OverlayForm
        id={id}
        isDirty={!!key || !!values.title}
        onSubmit={async () => {
          if (!ready) return;
          setRefused(null);
          // A starter field: the service refuses a form without one.
          const doc = addField(
            blankForm(
              key,
              values.target as FormSubmitTarget,
              lang,
              String(values.title).trim(),
              t("console.settings.forms.starterSection"),
            ),
            0,
            "text",
            lang,
            t("console.settings.forms.starterField"),
          );
          try {
            await save.mutateAsync({ key, document: doc });
            onDone();
            navigate(`/settings/forms/${key}`);
          } catch (e) {
            setRefused(isApiError(e) ? e.message : t("console.settings.forms.saveFailed"));
          }
        }}
      >
        <div className="grid gap-4">
          {fields.map((f) => (
            <Bound
              key={f.name}
              error={f.name === "key" ? (keyError ?? undefined) : undefined}
              field={f}
              value={values[f.name] ?? null}
              onChange={(v: FieldValue) => setValues((s) => ({ ...s, [f.name]: v }))}
            />
          ))}
          {refused ? (
            <p className="type-small text-danger" role="alert">
              {refused}
            </p>
          ) : null}
        </div>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- editor ---------------------------------------------------------------------------------------

export function FormEditorPage() {
  const { t, locale } = useI18n();
  const { key = "" } = useParams();
  const lang = editLanguage(locale);
  const locales = useMemo(() => [lang, "en"], [lang]);
  const draft = useFormDraft(key || null);
  const published = usePublishedForm(key ? { key } : null);
  const save = useSaveFormDraft();
  const publish = usePublishForm();
  const discard = useDiscardFormDraft();
  const navigate = useNavigate();
  const [doc, setDoc] = useState<FormDocument | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [newKind, setNewKind] = useState<FormFieldKind>("text");

  const noDraft = isApiError(draft.error, "not_found");
  const source = draft.data?.document ?? (noDraft ? published.data?.document : undefined);
  // The editor takes the loaded document once (a guarded reset while rendering).
  if (!doc && source) setDoc(source);

  // A published field's key is fixed: submissions made against it are stored under it.
  const lockedKeys = useMemo(
    () => new Set(published.data?.document.sections.flatMap((s) => s.fields.map((f) => f.key))),
    [published.data],
  );
  const check = useMemo(() => (doc ? checkDocument(doc) : null), [doc]);

  const edit = (next: FormDocument) => {
    setDoc(next);
    setDirty(true);
  };

  const saveDraft = async () => {
    if (!doc) return false;
    try {
      const r = await save.mutateAsync({ key, document: doc });
      setDoc(r.document);
      setDirty(false);
      return true;
    } catch (e) {
      notify.apiError(e);
      return false;
    }
  };

  if (draft.isError && !noDraft)
    return <ErrorNote error={draft.error} onRetry={() => void draft.refetch()} />;
  if (noDraft && published.isError)
    return <ErrorNote error={published.error} onRetry={() => void published.refetch()} />;

  const title = doc ? (localize(doc.title, locales) ?? key) : key;
  const status = dirty
    ? t("console.settings.forms.unsaved")
    : draft.data
      ? t("console.settings.forms.draftOf", { version: draft.data.version })
      : published.data
        ? t("console.settings.forms.editingPublished", { version: published.data.version })
        : "";

  return (
    <SettingsPage
      actions={
        <div className="flex flex-wrap gap-2">
          {draft.data ? (
            <Button
              isPending={discard.isPending}
              size="sm"
              variant="danger-soft"
              onPress={() => setDiscarding(true)}
            >
              {t("console.settings.forms.discard")}
            </Button>
          ) : null}
          <Button
            isDisabled={!doc || !dirty}
            isPending={save.isPending}
            size="sm"
            variant="secondary"
            onPress={() => {
              void saveDraft().then(
                (ok) => ok && notify.success(t("console.settings.forms.saved")),
              );
            }}
          >
            {t("console.settings.forms.saveDraft")}
          </Button>
          <Button
            isDisabled={!check?.ok || (!dirty && !draft.data)}
            isPending={publish.isPending}
            size="sm"
            onPress={() => setConfirming(true)}
          >
            {t("console.settings.forms.publish")}
          </Button>
        </div>
      }
      description={status}
      itemId="forms"
      title={title}
    >
      {!doc ? (
        <FormSkeleton label={t("console.settings.forms.loading")} />
      ) : (
        <>
          <SettingsCard title={t("console.settings.forms.form")}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Bound
                field={{
                  name: "title",
                  label: t("console.settings.forms.title"),
                  kind: "text",
                  required: true,
                }}
                value={doc.title[lang] ?? ""}
                onChange={(v) => edit({ ...doc, title: setText(doc.title, lang, String(v ?? "")) })}
              />
              <Bound
                field={{
                  name: "target",
                  label: t("console.settings.forms.targetLabel"),
                  description: t("console.settings.forms.targetHint"),
                  kind: "select",
                  required: true,
                  options: targetOptions(t),
                }}
                value={doc.submit.target}
                onChange={(v) => v && edit({ ...doc, submit: { target: v as FormSubmitTarget } })}
              />
            </div>
          </SettingsCard>

          {doc.sections.map((s, si) => (
            <SettingsCard
              key={s.id}
              action={
                doc.sections.length > 1 && s.fields.length === 0 ? (
                  <Button
                    aria-label={t("console.settings.forms.removeSection")}
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    onPress={() => edit(removeSection(doc, si))}
                  >
                    <TrashBin aria-hidden className="size-4" />
                  </Button>
                ) : undefined
              }
              title={localize(s.title, locales) ?? s.id}
            >
              <div className="space-y-4">
                <Bound
                  field={{
                    name: `section-${s.id}`,
                    label: t("console.settings.forms.sectionTitle"),
                    kind: "text",
                    required: true,
                  }}
                  value={s.title[lang] ?? ""}
                  onChange={(v) =>
                    edit({
                      ...doc,
                      sections: doc.sections.map((x, i) =>
                        i === si ? { ...x, title: setText(x.title, lang, String(v ?? "")) } : x,
                      ),
                    })
                  }
                />
                <FieldList
                  doc={doc}
                  lang={lang}
                  locales={locales}
                  lockedKeys={lockedKeys}
                  open={open}
                  sectionIndex={si}
                  t={t}
                  onChange={edit}
                  onOpen={setOpen}
                />
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-40 flex-1">
                    <Bound
                      field={{
                        name: `kind-${s.id}`,
                        label: t("console.settings.forms.fieldKind"),
                        kind: "select",
                        options: FIELD_KINDS.map((k) => ({
                          id: k,
                          label: t(`console.settings.forms.kind.${k}`),
                        })),
                      }}
                      value={newKind}
                      onChange={(v) => v && setNewKind(v as FormFieldKind)}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      const next = addField(
                        doc,
                        si,
                        newKind,
                        lang,
                        t(`console.settings.forms.kind.${newKind}`),
                      );
                      edit(next);
                      setOpen(next.sections[si]!.fields.at(-1)!.key);
                    }}
                  >
                    <Plus aria-hidden className="size-4" />
                    {t("console.settings.forms.addField")}
                  </Button>
                </div>
              </div>
            </SettingsCard>
          ))}

          <Button
            size="sm"
            variant="ghost"
            onPress={() => edit(addSection(doc, lang, t("console.settings.forms.newSection")))}
          >
            <Plus aria-hidden className="size-4" />
            {t("console.settings.forms.addSection")}
          </Button>

          <SettingsCard
            helper={t("console.settings.forms.previewHelper")}
            title={t("console.settings.forms.preview")}
          >
            {check?.ok ? (
              <StoredFormView
                key={JSON.stringify(check.document)}
                document={check.document}
                locales={locales}
                submitLabel={t("console.settings.forms.tryIt")}
                onSubmit={() => {
                  notify.success(t("console.settings.forms.previewOk"));
                }}
              />
            ) : (
              <ul className="type-small list-disc space-y-1 ps-5 text-danger" role="alert">
                {(check && !check.ok ? check.issues : []).map((i) => (
                  <li key={`${i.path}:${i.message}`}>{i.message}</li>
                ))}
              </ul>
            )}
          </SettingsCard>
        </>
      )}
      <ConfirmDialog
        isOpen={confirming}
        spec={{
          title: t("console.settings.forms.publishTitle"),
          body: t("console.settings.forms.publishBody"),
          confirmLabel: t("console.settings.forms.publish"),
          tone: "default",
        }}
        onConfirm={async () => {
          if (dirty && !(await saveDraft())) return;
          try {
            const r = await publish.mutateAsync({ key });
            setDoc(r.document);
            setDirty(false);
            notify.success(t("console.settings.forms.published", { version: r.version }));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setConfirming}
      />
      <ConfirmDialog
        isOpen={discarding}
        spec={{
          title: t("console.settings.forms.discardTitle"),
          body: published.data
            ? t("console.settings.forms.discardBody", { version: published.data.version })
            : t("console.settings.forms.discardBodyNew"),
          confirmLabel: t("console.settings.forms.discard"),
          tone: "danger",
        }}
        onConfirm={async () => {
          try {
            await discard.mutateAsync({ key });
            notify.success(t("console.settings.forms.discarded"));
            setDirty(false);
            // Back to the published version (the effect reloads it), or to the list if there is none.
            if (published.data) setDoc(published.data.document);
            else navigate("/settings/forms");
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setDiscarding}
      />
    </SettingsPage>
  );
}

function FieldList({
  doc,
  sectionIndex,
  lang,
  locales,
  lockedKeys,
  open,
  t,
  onChange,
  onOpen,
}: {
  doc: FormDocument;
  sectionIndex: number;
  lang: string;
  locales: readonly string[];
  lockedKeys: ReadonlySet<string>;
  open: string | null;
  t: Translate;
  onChange: (d: FormDocument) => void;
  onOpen: (key: string | null) => void;
}) {
  const fields = doc.sections[sectionIndex]!.fields;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: unknown) =>
    localize(fields.find((f) => f.key === id)?.label, locales) ?? String(id);
  // dnd-kit's built-in announcements are English only; these follow the console's locale.
  const accessibility = {
    screenReaderInstructions: { draggable: t("console.settings.forms.dnd.instructions") },
    announcements: {
      onDragStart: ({ active }: { active: { id: unknown } }) =>
        t("console.settings.forms.dnd.pickedUp", { field: nameOf(active.id) }),
      onDragOver: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.settings.forms.dnd.moved", {
              field: nameOf(active.id),
              over: nameOf(over.id),
            })
          : undefined,
      onDragEnd: ({ active, over }: { active: { id: unknown }; over: { id: unknown } | null }) =>
        over
          ? t("console.settings.forms.dnd.dropped", {
              field: nameOf(active.id),
              over: nameOf(over.id),
            })
          : t("console.settings.forms.dnd.cancelled", { field: nameOf(active.id) }),
      onDragCancel: ({ active }: { active: { id: unknown } }) =>
        t("console.settings.forms.dnd.cancelled", { field: nameOf(active.id) }),
    },
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id)
      onChange(moveField(doc, sectionIndex, String(active.id), String(over.id)));
  };

  if (fields.length === 0)
    return <p className="type-small text-muted">{t("console.settings.forms.noFields")}</p>;

  return (
    <DndContext
      accessibility={accessibility}
      collisionDetection={closestCenter}
      sensors={sensors}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={fields.map((f) => f.key)} strategy={verticalListSortingStrategy}>
        <ul aria-label={t("console.settings.forms.fields")} className="space-y-2">
          {fields.map((f) => (
            <FieldRow
              key={f.key}
              doc={doc}
              field={f}
              isOpen={open === f.key}
              lang={lang}
              locales={locales}
              locked={lockedKeys.has(f.key)}
              t={t}
              onChange={onChange}
              onToggle={() => onOpen(open === f.key ? null : f.key)}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function FieldRow({
  doc,
  field: f,
  isOpen,
  lang,
  locales,
  locked,
  t,
  onChange,
  onToggle,
}: {
  doc: FormDocument;
  field: FormFieldDoc;
  isOpen: boolean;
  lang: string;
  locales: readonly string[];
  locked: boolean;
  t: Translate;
  onChange: (d: FormDocument) => void;
  onToggle: () => void;
}) {
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: f.key });
  const label = localize(f.label, locales) ?? f.key;
  return (
    <li
      ref={setNodeRef}
      className={clsx(
        "rounded-surface border border-separator bg-surface",
        isDragging && "relative z-10 shadow-overlay",
      )}
      style={{ transform: CSS.Transform.toString(transform), transition: transition }}
    >
      <div className="flex items-center gap-2 p-1.5">
        <button
          ref={setActivatorNodeRef}
          aria-label={t("console.settings.forms.dragField", { field: label })}
          className={clsx(
            "flex size-8 shrink-0 items-center justify-center",
            DRAG_HANDLE_STATES,
            isDragging && DRAG_HANDLE_DRAGGING,
          )}
          type="button"
          {...attributes}
          {...listeners}
        >
          <Bars aria-hidden className="size-4" />
        </button>
        <button
          aria-expanded={isOpen}
          className="flex min-w-0 flex-1 flex-col items-start rounded-control px-1 py-0.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-focus"
          type="button"
          onClick={onToggle}
        >
          <span className="truncate font-medium">
            {label}
            {f.required ? (
              <span className="text-muted"> · {t("console.settings.forms.requiredShort")}</span>
            ) : null}
          </span>
          <span className="type-small text-muted">
            {t(`console.settings.forms.kind.${f.kind}`)}
            {f.visibleWhen ? ` · ${t("console.settings.forms.hasRule")}` : ""}
          </span>
        </button>
        <Button
          aria-label={t("console.settings.forms.removeField", { field: label })}
          isIconOnly
          size="sm"
          variant="ghost"
          onPress={() => onChange(removeField(doc, f.key))}
        >
          <TrashBin aria-hidden className="size-4" />
        </Button>
      </div>
      {isOpen ? (
        <FieldEditor
          doc={doc}
          field={f}
          lang={lang}
          locales={locales}
          locked={locked}
          t={t}
          onChange={onChange}
        />
      ) : null}
    </li>
  );
}

const RULE_OPS = (target: FormFieldDoc | undefined): FormRuleOp[] =>
  !target
    ? []
    : target.kind === "switch"
      ? ["equals"]
      : hasOptions(target.kind)
        ? ["in", "equals", "notEquals", "filled", "empty"]
        : ["filled", "empty"];

function FieldEditor({
  doc,
  field: f,
  lang,
  locales,
  locked,
  t,
  onChange,
}: {
  doc: FormDocument;
  field: FormFieldDoc;
  lang: string;
  locales: readonly string[];
  locked: boolean;
  t: Translate;
  onChange: (d: FormDocument) => void;
}) {
  const [keyDraft, setKeyDraft] = useState(f.key);
  // Local text: deriving it from the options would drop the newline being typed.
  const [optionsDraft, setOptionsDraft] = useState(() =>
    (f.options ?? []).map((o) => o.label[lang] ?? localize(o.label, locales) ?? "").join("\n"),
  );
  const patch = (fn: (x: FormFieldDoc) => FormFieldDoc) => onChange(updateField(doc, f.key, fn));
  const taken = doc.sections.flatMap((s) => s.fields.map((x) => x.key)).filter((k) => k !== f.key);
  const keyError = !FORM_KEY.test(keyDraft)
    ? t("console.settings.forms.keyInvalid")
    : taken.includes(keyDraft)
      ? t("console.settings.forms.keyTaken")
      : undefined;
  const earlier = earlierFields(doc, f.key);
  const rule = f.visibleWhen;
  const ruleTarget = earlier.find((x) => x.key === rule?.field);
  const ops = RULE_OPS(ruleTarget);
  const textOf = (x: Record<string, string> | undefined) => localize(x, locales) ?? "";
  const num = (v: FieldValue) => (typeof v === "number" ? v : undefined);
  const optionChoices = (ruleTarget?.options ?? []).map((o) => ({
    id: o.id,
    label: textOf(o.label) || o.id,
  }));

  return (
    <div className="grid gap-4 border-t border-separator p-3 sm:grid-cols-2">
      <Bound
        field={{
          name: "label",
          label: t("console.settings.forms.fieldLabel"),
          kind: "text",
          required: true,
        }}
        value={f.label[lang] ?? ""}
        onChange={(v) => patch((x) => ({ ...x, label: setText(x.label, lang, String(v ?? "")) }))}
      />
      {locked ? (
        <div>
          <p className="type-label">{t("console.settings.forms.key")}</p>
          <code className="type-small" dir="ltr">
            {f.key}
          </code>
          <p className="type-small text-muted">{t("console.settings.forms.keyLocked")}</p>
        </div>
      ) : (
        <div
          onBlur={() => {
            if (!keyError && keyDraft !== f.key) onChange(renameField(doc, f.key, keyDraft));
          }}
        >
          <Bound
            error={keyError}
            field={{
              name: "key",
              label: t("console.settings.forms.key"),
              description: t("console.settings.forms.keyHint"),
              kind: "text",
              required: true,
            }}
            value={keyDraft}
            onChange={(v) => setKeyDraft(String(v ?? "").trim())}
          />
        </div>
      )}
      <Bound
        field={{
          name: "kind",
          label: t("console.settings.forms.fieldKind"),
          kind: "select",
          options: FIELD_KINDS.map((k) => ({
            id: k,
            label: t(`console.settings.forms.kind.${k}`),
          })),
        }}
        value={f.kind}
        onChange={(v) => {
          if (!v) return;
          const options = hasOptions(v as FormFieldKind)
            ? (f.options ?? [{ id: "option", label: { ...f.label } }])
            : undefined;
          setOptionsDraft((options ?? []).map((o) => o.label[lang] ?? "").join("\n"));
          patch((x) => ({ ...x, kind: v as FormFieldKind, options }));
        }}
      />
      <Bound
        field={{ name: "required", label: t("console.settings.forms.required"), kind: "switch" }}
        value={!!f.required}
        onChange={(v) => patch((x) => ({ ...x, required: v === true }))}
      />
      <Bound
        field={{
          name: "description",
          label: t("console.settings.forms.fieldHelp"),
          kind: "textarea",
          wide: true,
        }}
        value={f.description?.[lang] ?? ""}
        onChange={(v) =>
          patch((x) => ({ ...x, description: setText(x.description, lang, String(v ?? "")) }))
        }
      />
      {hasOptions(f.kind) ? (
        <div className="sm:col-span-2">
          <Bound
            field={{
              name: "options",
              label: t("console.settings.forms.options"),
              description: t("console.settings.forms.optionsHint"),
              kind: "textarea",
              required: true,
            }}
            value={optionsDraft}
            onChange={(v) => {
              setOptionsDraft(String(v ?? ""));
              patch((x) => ({ ...x, options: optionsFromLines(String(v ?? ""), lang, x.options) }));
            }}
          />
        </div>
      ) : null}
      {f.kind === "text" || f.kind === "textarea" ? (
        <>
          <Bound
            field={{
              name: "minLength",
              label: t("console.settings.forms.minLength"),
              kind: "number",
              min: 0,
              max: 5000,
            }}
            value={f.validation?.minLength ?? null}
            onChange={(v) =>
              patch((x) => ({ ...x, validation: { ...x.validation, minLength: num(v) } }))
            }
          />
          <Bound
            field={{
              name: "maxLength",
              label: t("console.settings.forms.maxLength"),
              kind: "number",
              min: 1,
              max: 5000,
            }}
            value={f.validation?.maxLength ?? null}
            onChange={(v) =>
              patch((x) => ({ ...x, validation: { ...x.validation, maxLength: num(v) } }))
            }
          />
        </>
      ) : null}
      {f.kind === "number" ? (
        <>
          <Bound
            field={{ name: "min", label: t("console.settings.forms.min"), kind: "number" }}
            value={f.validation?.min ?? null}
            onChange={(v) => patch((x) => ({ ...x, validation: { ...x.validation, min: num(v) } }))}
          />
          <Bound
            field={{ name: "max", label: t("console.settings.forms.max"), kind: "number" }}
            value={f.validation?.max ?? null}
            onChange={(v) => patch((x) => ({ ...x, validation: { ...x.validation, max: num(v) } }))}
          />
        </>
      ) : null}

      {/* Visibility: one comparison against an earlier field (the stored format's only rule). */}
      <Bound
        field={{
          name: "ruleField",
          label: t("console.settings.forms.showWhen"),
          description: t("console.settings.forms.showWhenHint"),
          kind: "select",
          options: [
            { id: "", label: t("console.settings.forms.always") },
            ...earlier.map((x) => ({ id: x.key, label: textOf(x.label) || x.key })),
          ],
        }}
        value={rule?.field ?? ""}
        onChange={(v) => {
          const target = earlier.find((x) => x.key === v);
          patch(({ visibleWhen: _, ...x }) =>
            target
              ? {
                  ...x,
                  visibleWhen:
                    target.kind === "switch"
                      ? { field: target.key, op: "equals", value: true }
                      : { field: target.key, op: "filled" },
                }
              : x,
          );
        }}
      />
      {rule && ruleTarget ? (
        <Bound
          field={{
            name: "ruleOp",
            label: t("console.settings.forms.ruleOp"),
            kind: "select",
            options: ops.map((op) => ({ id: op, label: t(`console.settings.forms.op.${op}`) })),
          }}
          value={rule.op}
          onChange={(v) =>
            v &&
            patch((x) => {
              const op = v as FormRuleOp;
              const value =
                op === "filled" || op === "empty"
                  ? undefined
                  : op === "in"
                    ? optionChoices[0]
                      ? [optionChoices[0].id]
                      : []
                    : ruleTarget.kind === "switch"
                      ? true
                      : (optionChoices[0]?.id ?? "");
              return {
                ...x,
                visibleWhen: {
                  field: ruleTarget.key,
                  op,
                  ...(value === undefined ? {} : { value }),
                },
              };
            })
          }
        />
      ) : null}
      {rule && ruleTarget && ruleTarget.kind === "switch" ? (
        <Bound
          field={{
            name: "ruleValue",
            label: t("console.settings.forms.ruleValue"),
            kind: "select",
            options: [
              { id: "true", label: t("console.settings.forms.isOn") },
              { id: "false", label: t("console.settings.forms.isOff") },
            ],
          }}
          value={String(rule.value === true)}
          onChange={(v) => patch((x) => ({ ...x, visibleWhen: { ...rule, value: v === "true" } }))}
        />
      ) : null}
      {rule &&
      ruleTarget &&
      hasOptions(ruleTarget.kind) &&
      (rule.op === "equals" || rule.op === "notEquals") ? (
        <Bound
          field={{
            name: "ruleValue",
            label: t("console.settings.forms.ruleValue"),
            kind: "select",
            options: optionChoices,
          }}
          value={typeof rule.value === "string" ? rule.value : ""}
          onChange={(v) =>
            patch((x) => ({ ...x, visibleWhen: { ...rule, value: String(v ?? "") } }))
          }
        />
      ) : null}
      {rule && ruleTarget && hasOptions(ruleTarget.kind) && rule.op === "in" ? (
        <Bound
          field={{
            name: "ruleValues",
            label: t("console.settings.forms.ruleValues"),
            kind: "multiselect",
            options: optionChoices,
            wide: true,
          }}
          value={Array.isArray(rule.value) ? rule.value.map(String) : []}
          onChange={(v) =>
            patch((x) => ({
              ...x,
              visibleWhen: { ...rule, value: Array.isArray(v) ? [...v] : [] },
            }))
          }
        />
      ) : null}
    </div>
  );
}
