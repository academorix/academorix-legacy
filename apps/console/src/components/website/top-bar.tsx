import {
  ChevronDown,
  ChevronLeft,
  CircleCheck,
  CircleExclamation,
  Cloud,
  EyeSlash,
  Lock,
  Pencil,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label, Separator, Spinner } from "@heroui/react";
import { clsx } from "clsx";
import { Header } from "react-aria-components";

import { errorSentence, StatusChip } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { EditorSegment } from "./editor-bits";
import type { SaveStatus } from "./use-website-draft";
import type { PreviewSurface } from "./website-model";

/*
 * The pieces the Website editor puts in the console's top bar and its toolbar (the editor has no
 * bar of its own any more: it is a work surface, owner rule of 16 Nov, W2 and W3). `EditorViews`
 * is the four views (Website, Mobile app, Email, Invoice) as ONE segmented control for the top
 * bar's views slot; `StandingChip` ("Draft · 3 unpublished changes", "Published", "Not published
 * yet") and `SaveWords` (the autosave in words) say where the draft stands; `PublishAction` is the
 * one primary action. The breadcrumb "Website › <page>" is declared by the editor itself.
 */

export interface DraftStanding {
  /** Never published. */
  notLive: boolean;
  /** Things a publish would change (0 = nothing waiting). */
  changes: number;
}

const SURFACES = [
  "website",
  "app",
  "email",
  "invoice",
] as const satisfies readonly PreviewSurface[];

/** The views of the surface: one segmented control, for the top bar's views slot. */
export function EditorViews({
  surface,
  onSurface,
}: {
  surface: PreviewSurface;
  onSurface: (s: PreviewSurface) => void;
}) {
  const t = useT();
  return (
    <EditorSegment<PreviewSurface>
      ariaLabel={t("console.website.surface.label")}
      options={SURFACES.map((id) => ({
        id,
        label: t.dynamic(`console.website.surface.${id}`, id),
      }))}
      value={surface}
      onChange={onSurface}
    />
  );
}

/**
 * The Publish menu's two actions that change what every visitor sees (canvas EditorStepUp "Opens
 * from the Publish menu"): both ask "Confirm it's you" first. Absent = a plain Publish button.
 */
export interface PublishGoing {
  canOffline: boolean;
  canClassic: boolean;
  onOffline: () => void;
  onClassic: () => void;
}

/** The one primary action: Publish, with its menu when the editor offers one. */
export function PublishAction({
  canPublish,
  going,
  onPublish,
}: {
  canPublish: boolean;
  going?: PublishGoing;
  onPublish: () => void;
}) {
  const t = useT();
  return going ? (
    <PublishSplit canPublish={canPublish} going={going} onPublish={onPublish} />
  ) : (
    <Button isDisabled={!canPublish} size="sm" variant="primary" onPress={onPublish}>
      {t("console.settings.website.publish")}
    </Button>
  );
}

/** Where the draft stands against the live website, as a chip (icon and words). */
export function StandingChip({ standing }: { standing: DraftStanding }) {
  const t = useT();
  if (standing.notLive)
    return <StatusChip icon={Pencil} label={t("console.website.status.notLive")} tone="default" />;
  if (standing.changes > 0)
    return (
      <StatusChip
        icon={Pencil}
        label={t("console.website.status.changes", { count: standing.changes })}
        tone="warning"
      />
    );
  return <StatusChip icon={CircleCheck} label={t("console.website.status.live")} tone="success" />;
}

/** Where the autosave is, in words with an icon (never colour alone). */
export function SaveWords({
  save,
  onRetry,
  collapse = false,
}: {
  save: SaveStatus;
  onRetry: () => void;
  /** In the toolbar: below 56 rem the words stay for screen readers and the icon shows. */
  collapse?: boolean;
}) {
  const t = useT();
  const spin =
    save.kind === "saving" ||
    save.kind === "pending" ||
    save.kind === "connecting" ||
    save.kind === "reconnecting";
  const tone =
    save.kind === "reconnecting"
      ? "text-warning"
      : save.kind === "error" ||
          save.kind === "invalid" ||
          save.kind === "tooLarge" ||
          save.kind === "closed"
        ? "text-danger"
        : "text-muted";
  const words = (() => {
    switch (save.kind) {
      case "saved":
        return t("console.website.save.saved");
      case "pending":
      case "saving":
        return t("console.website.save.saving");
      case "invalid":
        return t("console.website.save.invalid");
      case "tooLarge":
        return t("console.website.save.tooLarge");
      case "error":
        return t("console.website.save.failed");
      // The shared live draft (sites.coedit, plan §18).
      case "connecting":
        return t("console.website.coedit.connecting");
      case "reconnecting":
        return t("console.website.coedit.reconnecting");
      case "closed":
        return t("console.website.coedit.closed");
    }
  })();
  const Icon =
    save.kind === "saved"
      ? CircleCheck
      : save.kind === "error"
        ? TriangleExclamation
        : CircleExclamation;
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span
        aria-live="polite"
        className={clsx("type-caption flex items-center gap-1", tone)}
        role="status"
      >
        {spin ? (
          <Spinner aria-hidden className="size-3.5" size="sm" />
        ) : (
          <Icon aria-hidden className="size-3.5" />
        )}
        <span
          className={collapse ? "@max-[56rem]:sr-only" : undefined}
          title={save.kind === "error" ? errorSentence(save.error) : undefined}
        >
          {words}
        </span>
      </span>
      {save.kind === "error" && !save.noRetry ? (
        <Button size="sm" variant="ghost" onPress={onRetry}>
          {t("console.website.save.retry")}
        </Button>
      ) : null}
    </span>
  );
}

/**
 * Publish and its menu (canvas EditorStepUp): the primary button, then a joined chevron that opens
 * "Publish…", and under "Asks you to confirm it's you" the two actions that take the live site
 * away (each with its lock). The menu opens 8 px below, aligned to the end edge.
 */
function PublishSplit({
  canPublish,
  going,
  onPublish,
}: {
  canPublish: boolean;
  going: PublishGoing;
  onPublish: () => void;
}) {
  const t = useT();
  const items: Record<string, () => void> = {
    publish: onPublish,
    offline: going.onOffline,
    classic: going.onClassic,
  };
  return (
    <span className="flex shrink-0 items-center">
      <Button
        className="rounded-e-none"
        isDisabled={!canPublish}
        size="sm"
        variant="primary"
        onPress={onPublish}
      >
        {t("console.settings.website.publish")}
      </Button>
      <Dropdown>
        <Button
          isIconOnly
          aria-label={t("console.website.publishMenu.open")}
          className="rounded-s-none border-s border-accent-foreground/25"
          size="sm"
          variant="primary"
        >
          <ChevronDown aria-hidden className="size-4" />
        </Button>
        <Dropdown.Popover className="min-w-[260px]" offset={8} placement="bottom end">
          <Dropdown.Menu
            aria-label={t("console.website.publishMenu.title")}
            disabledKeys={[
              ...(canPublish ? [] : ["publish"]),
              ...(going.canOffline ? [] : ["offline"]),
            ]}
            onAction={(key) => items[String(key)]?.()}
          >
            <Dropdown.Section>
              <Dropdown.Item id="publish" textValue={t("console.website.publishMenu.publish")}>
                <Cloud aria-hidden className="size-4 text-muted" />
                <Label>{t("console.website.publishMenu.publish")}</Label>
              </Dropdown.Item>
            </Dropdown.Section>
            <Separator />
            <Dropdown.Section>
              <Header className="type-caption px-3 py-1.5 font-semibold! text-muted">
                {t("console.website.stepUp.asks")}
              </Header>
              <Dropdown.Item id="offline" textValue={t("console.website.settings.offline")}>
                <EyeSlash aria-hidden className="size-4 text-muted" />
                <Label>{t("console.website.settings.offline")}</Label>
                <Lock aria-hidden className="ms-auto size-4 text-muted" />
              </Dropdown.Item>
              {going.canClassic ? (
                <Dropdown.Item id="classic" textValue={t("console.website.settings.classic")}>
                  <ChevronLeft aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
                  <Label>{t("console.website.settings.classic")}</Label>
                  <Lock aria-hidden className="ms-auto size-4 text-muted" />
                </Dropdown.Item>
              ) : null}
            </Dropdown.Section>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </span>
  );
}
