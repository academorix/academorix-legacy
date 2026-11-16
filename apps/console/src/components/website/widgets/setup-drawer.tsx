import {
  useCreateSavedWidget,
  useMe,
  useSaveSavedWidget,
  useSavedWidgets,
} from "@academorix/api/react";
import type { SavedWidgetWire } from "@academorix/domain";
import { ArrowLeft, ArrowRight, Check, Eye, LayoutColumns, Xmark } from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useParams } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import {
  RouteDrawer,
  useOverlayLayer,
  useRouteOverlay,
  type OverlaySize,
} from "@/components/dashboard/drawer";
import {
  browserDraftStorage,
  draftOwner,
  draftStorageKey,
  readDraft,
  writeDraft,
} from "@/components/dashboard/flows/flow-draft";
import { formatTime } from "@/components/dashboard/format";
import { usePersistentFlag } from "@/components/dashboard/layout";
import { notify } from "@/components/platform";

import { WebsiteStrings } from "../website-strings";
import { CodeStep, ShowsStep, SitesStep, StyleStep, TestStep, WidgetStep } from "./setup-steps";
import { useWidgetT } from "./strings";
import { useWidgetsSite, type WidgetsSite } from "./use-widgets-site";
import { WidgetsGate } from "./widgets-page";
import { WidgetPreview } from "./widget-preview";
import { DEFAULT_DRAFT, draftFrom, STEPS, stepStates, type WidgetDraft } from "./widgets-model";

/*
 * Route: /website/widgets/new — "Add a widget to your site" (canvas EmbedSetup, EmbedSnippet;
 * ui.md §5f "Create and edit open as route drawers"; study 03 §12): a route drawer over the
 * Widgets page with six steps and the live preview beside it on wide screens (above the step on
 * narrow ones). The drawer dims the page behind it (the shared Sheet's scrim); the preview sits
 * inside the drawer, so it is never behind the scrim.
 *
 * The choices are kept as the person goes, in this browser only, with the console's create-flow
 * draft (`flow-draft.ts`: per academy and person, cleared at sign-out), so closing the drawer
 * keeps them. The allowed sites (step 4) are the chosen publishable key's, saved on the server as
 * they are added; the code (step 5) carries that key.
 */

const FLOW_ID = "website-widget";
/** Side by side from here (ui.md §5 "Editors with a live result": below 1180 px it stacks). */
const SIDE_BY_SIDE = "(min-width: 1180px)";

export function WidgetSetupRoute() {
  return (
    <WebsiteStrings>
      <SetupRoute />
    </WebsiteStrings>
  );
}

function SetupRoute() {
  const w = useWidgetT();
  const site = useWidgetsSite();
  const wide = useMediaQuery(SIDE_BY_SIDE);
  const [previewOn, setPreviewOn] = usePersistentFlag("academorix.widgets.preview", true);
  const [narrow, setNarrow] = usePersistentFlag("academorix.widgets.narrow", true);
  const [label, setLabel] = useState(w("console.website.widgets.drawer.title"));

  // The drawer's width: the preview beside a narrow form (xl), or the form alone (md / lg).
  const ready = site.state === "ready";
  const sideBySide = ready && wide && previewOn && narrow;
  const size: Exclude<OverlaySize, "full"> = sideBySide ? "xl" : narrow ? "md" : "lg";

  return (
    <RouteDrawer ariaLabel={label} size={size}>
      {site.state === "ready" ? (
        <SetupOwner
          narrow={narrow}
          previewOn={previewOn}
          sideBySide={sideBySide}
          site={site}
          onLabel={setLabel}
          onNarrow={setNarrow}
          onPreview={setPreviewOn}
        />
      ) : (
        <GateInDrawer site={site} />
      )}
    </RouteDrawer>
  );
}

/** Switched off, loading, refused or failed: said inside the drawer, with its close button. */
function GateInDrawer({ site }: { site: WidgetsSite }) {
  const w = useWidgetT();
  const layer = useOverlayLayer();
  return (
    <>
      <Sheet.Header
        className="flex flex-row items-center gap-3 border-b border-separator pb-3 pt-[max(1rem,env(safe-area-inset-top))]"
        data-editor-drawer=""
      >
        <Sheet.Heading className="type-h3 grow">
          {w("console.website.widgets.drawer.title")}
        </Sheet.Heading>
        <Button
          isIconOnly
          aria-label={w("console.website.widgets.drawer.close")}
          size="sm"
          variant="ghost"
          onPress={() => layer.requestClose()}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </Sheet.Header>
      <Sheet.Body className="min-h-0 flex-1 overflow-y-auto py-4">
        <WidgetsGate site={site}>{() => null}</WidgetsGate>
      </Sheet.Body>
    </>
  );
}

/**
 * Waits for who is signed in, so the draft is read for this academy and this person only. At
 * /website/widgets/<id> it also waits for the saved widget, whose choices the steps start from.
 */
function SetupOwner(props: SetupProps) {
  const me = useMe();
  const { widgetId } = useParams();
  const saved = useSavedWidgets(!!widgetId);
  const owner = draftOwner(me.data?.activeTenantId, me.data?.user.id);
  if (me.isPending || (widgetId && saved.isPending)) return null;
  const editing = widgetId ? (saved.data?.widgets.find((x) => x.id === widgetId) ?? null) : null;
  return (
    <SetupFlow
      key={`${owner ?? "none"}:${editing?.id ?? "new"}`}
      {...props}
      editing={editing}
      owner={owner}
    />
  );
}

interface SetupProps {
  site: Extract<WidgetsSite, { state: "ready" }>;
  sideBySide: boolean;
  previewOn: boolean;
  narrow: boolean;
  onPreview: (on: boolean) => void;
  onNarrow: (narrow: boolean) => void;
  onLabel: (label: string) => void;
}

function SetupFlow({
  site,
  sideBySide,
  previewOn,
  narrow,
  onPreview,
  onNarrow,
  onLabel,
  owner,
  editing,
}: SetupProps & { owner: string | null; editing: SavedWidgetWire | null }) {
  const w = useWidgetT();
  const layer = useOverlayLayer();
  const overlay = useRouteOverlay();
  const create = useCreateSavedWidget();
  const update = useSaveSavedWidget();
  const storage = useMemo(() => browserDraftStorage(), []);
  // A saved widget keeps its own draft while it is changed; a new one the flow's.
  const key = draftStorageKey(owner, editing ? `${FLOW_ID}:${editing.id}` : FLOW_ID);

  const [state, setState] = useState(() => {
    const saved = readDraft<Record<string, unknown>>(storage, key, STEPS.length);
    return {
      draft: saved
        ? draftFrom(saved.values)
        : editing
          ? draftFrom({ widget: editing.widget, ...editing.settings })
          : DEFAULT_DRAFT,
      step: saved?.stepIndex ?? 0,
      savedAt: saved?.savedAt || null,
    };
  });
  const { draft, step, savedAt } = state;

  const save = useCallback(
    (next: { draft: WidgetDraft; step: number }) => {
      const at = new Date();
      writeDraft(
        storage,
        key,
        {
          values: next.draft as unknown as Record<string, unknown>,
          stepIndex: next.step,
          completed: Array.from({ length: next.step }, (_, i) => i),
        },
        () => at,
      );
      setState({ ...next, savedAt: at.toISOString() });
    },
    [storage, key],
  );

  const set = (patch: Partial<WidgetDraft>) => save({ draft: { ...draft, ...patch }, step });
  const go = (to: number) => save({ draft, step: Math.max(0, Math.min(STEPS.length - 1, to)) });

  const stepName = (i: number) => w(`console.website.widgets.step.${STEPS[i]}.name`);
  const label = w("console.website.widgets.drawer.label", {
    step: step + 1,
    total: STEPS.length,
    name: stepName(step),
  });
  // The dialog's accessible name follows the step (the board's "…, step 2 of 6, Style").
  useEffect(() => onLabel(label), [label, onLabel]);

  // "Save widget": the choices are kept on the server (the Widgets tab's row), the draft dropped.
  const finish = async () => {
    const settings = {
      look: draft.look,
      mode: draft.mode,
      theme: draft.theme,
      lang: draft.lang,
      keyId: draft.keyId ?? null,
      branch: draft.branch ?? null,
    };
    const name = editing?.name ?? w(`console.website.widgets.kind.${draft.widget}.name`);
    try {
      if (editing)
        await update.mutateAsync({ id: editing.id, name, widget: draft.widget, settings });
      else await create.mutateAsync({ name, widget: draft.widget, settings });
    } catch (e) {
      notify.apiError(e);
      return;
    }
    writeDraft(storage, key, null);
    notify.success(w("console.website.widgets.saved.title"), {
      description: w("console.website.widgets.saved.body"),
    });
    overlay.handleSuccess();
  };

  const last = step === STEPS.length - 1;
  const showPreviewStacked = !sideBySide && previewOn;

  const body =
    step === 0 ? (
      <WidgetStep draft={draft} set={set} />
    ) : step === 1 ? (
      <StyleStep academyName={site.academyName} draft={draft} set={set} view={site.view} />
    ) : step === 2 ? (
      <ShowsStep draft={draft} set={set} view={site.view} />
    ) : step === 3 ? (
      <SitesStep draft={draft} set={set} />
    ) : step === 4 ? (
      <CodeStep
        academyName={site.academyName}
        draft={draft}
        origin={site.origin}
        set={set}
        view={site.view}
      />
    ) : (
      <TestStep draft={draft} origin={site.origin} view={site.view} />
    );

  const preview = (stacked: boolean) => (
    <WidgetPreview
      academyName={site.academyName}
      draft={draft}
      origin={site.origin}
      stacked={stacked}
      view={site.view}
    />
  );

  return (
    <div className="flex h-full min-h-0 w-full">
      {sideBySide ? preview(false) : null}
      <div
        className={clsx(
          "flex h-full min-h-0 min-w-0 flex-col",
          sideBySide ? "w-[560px] shrink-0" : "w-full",
        )}
      >
        <Sheet.Header
          className="flex flex-row items-start gap-2 border-b border-separator pb-3 pt-[max(1rem,env(safe-area-inset-top))]"
          data-editor-drawer=""
          data-drawer-width={sideBySide ? "with-preview" : undefined}
        >
          <div className="flex min-w-0 grow flex-col gap-0.5">
            <Sheet.Heading className="type-title">
              {w("console.website.widgets.drawer.title")}
            </Sheet.Heading>
            <span className="type-caption text-muted" aria-live="polite">
              {savedAt
                ? w("console.website.widgets.drawer.saved", { time: formatTime(savedAt) })
                : w("console.website.widgets.drawer.keptHere")}
            </span>
          </div>
          <IconButton
            label={w(
              previewOn
                ? "console.website.widgets.drawer.hidePreview"
                : "console.website.widgets.drawer.showPreview",
            )}
            on={previewOn}
            onPress={() => onPreview(!previewOn)}
          >
            <Eye aria-hidden className="size-4" />
          </IconButton>
          <IconButton
            label={w(
              narrow
                ? "console.website.widgets.drawer.widthNarrow"
                : "console.website.widgets.drawer.widthWide",
            )}
            onPress={() => onNarrow(!narrow)}
          >
            <LayoutColumns aria-hidden className="size-4" />
          </IconButton>
          <IconButton
            label={w("console.website.widgets.drawer.close")}
            onPress={() => layer.requestClose()}
          >
            <Xmark aria-hidden className="size-4" />
          </IconButton>
        </Sheet.Header>

        <StepHead step={step} stepName={stepName} />

        <Sheet.Body className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto py-4 [scrollbar-gutter:stable]">
          {showPreviewStacked ? <div className="h-[480px] shrink-0">{preview(true)}</div> : null}
          {body}
        </Sheet.Body>

        <Sheet.Footer className="flex flex-wrap items-center gap-2 border-t border-separator pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {step === 0 ? (
            <Button variant="ghost" onPress={() => layer.requestClose()}>
              {w("console.website.widgets.drawer.cancel")}
            </Button>
          ) : (
            <Button variant="outline" onPress={() => go(step - 1)}>
              <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {w(`console.website.widgets.back.${STEPS[step - 1]}`)}
            </Button>
          )}
          <span className="grow" />
          <span className="type-caption hidden text-muted sm:inline">
            {w("console.website.widgets.drawer.asYouGo")}
          </span>
          {last ? (
            <Button isPending={create.isPending || update.isPending} onPress={() => void finish()}>
              <Check aria-hidden className="size-4" />
              {w("console.website.widgets.drawer.save")}
            </Button>
          ) : (
            <Button onPress={() => go(step + 1)}>
              {w(`console.website.widgets.continue.${STEPS[step + 1]}`)}
              <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
            </Button>
          )}
        </Sheet.Footer>
      </div>
    </div>
  );
}

/** A header icon button with its name in a tooltip. */
function IconButton({
  label,
  onPress,
  children,
  on,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
  /** The toggle is on: the board draws it with the brand-mark edge (`iconbtn on`). */
  on?: boolean;
}) {
  return (
    <Tooltip delay={300}>
      <Button
        isIconOnly
        aria-label={label}
        aria-pressed={on}
        className={clsx(
          "rounded-(--r-control)",
          on && "bg-default shadow-[inset_0_0_0_1.5px_var(--mark)]",
        )}
        size="sm"
        variant="ghost"
        onPress={onPress}
      >
        {children}
      </Button>
      <Tooltip.Content placement="bottom">{label}</Tooltip.Content>
    </Tooltip>
  );
}

/**
 * The step strip under the header (canvas `.w6-stephead`): six slanted speed bars filled up to
 * the current step, then the six names, done ones with a tick, the current one marked.
 */
function StepHead({ step, stepName }: { step: number; stepName: (i: number) => string }) {
  const w = useWidgetT();
  const states = stepStates(step);
  return (
    <div className="flex shrink-0 flex-col gap-2 border-b border-separator px-5 py-3">
      <span
        aria-label={w("console.website.widgets.drawer.progress", {
          step: step + 1,
          total: STEPS.length,
          name: stepName(step),
        })}
        className="grid grid-cols-6 gap-1"
        role="img"
      >
        {states.map((s, i) => (
          <i
            key={i}
            className={clsx(
              "block h-1.5 -skew-x-[20deg] rounded-sm",
              s === "upcoming" ? "bg-surface-tertiary" : "bg-accent",
              s === "current" && "opacity-60",
            )}
          />
        ))}
      </span>
      <ol className="flex justify-between gap-x-3">
        {states.map((s, i) => (
          <li
            key={STEPS[i]}
            aria-current={s === "current" ? "step" : undefined}
            className={clsx(
              "flex min-w-0 items-start gap-1 type-caption ",
              s === "current" ? "font-semibold! text-foreground" : "text-muted",
            )}
          >
            {s === "done" ? (
              <>
                <Check aria-hidden className="mt-px size-3 shrink-0 text-mark" />
                <span className="whitespace-nowrap">{stepName(i)}</span>
                <span className="sr-only">{w("console.website.widgets.drawer.stepDone")}</span>
              </>
            ) : (
              <span className="whitespace-nowrap">
                {i + 1} {stepName(i)}
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
