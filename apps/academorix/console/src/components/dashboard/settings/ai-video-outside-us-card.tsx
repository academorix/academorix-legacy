import type { AiSettings } from "@academorix/api";
import { useUpdateAiSettings } from "@academorix/api/react";
import { VIDEO_OUTSIDE_US_WORDING_VERSION } from "@academorix/domain";
import { CircleCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/platform";
import { errorSentence, notify } from "@/components/platform/notify";
import { SettingSwitch } from "@/components/platform/setting-switch";
import { useT, useTn } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import {
  canTurnOnVideoOutsideUs,
  videoOutsideUsAction,
  videoOutsideUsBody,
  videoOutsideUsState,
  videoWordsNeedReload,
} from "./ai-video-outside-us-model";

/*
 * Settings → AI, "Match video AI outside the US" (ACA-2499; CTO decision 26 Nov on ACA-1422):
 * "Ask about this match" and video summaries for an academy whose data region is not the US. The
 * academy setting `ai.video.ask.outsideUs`, off by default, is enforced by the server; this card
 * only shows and asks for it.
 *
 * Everyone who can open the page sees whether it is on; owners / admins (the server's
 * `canManage`) change it. Turning it on opens the words dialog: the words this build shows
 * (`setting.ai.video.ask.outsideUs.description`) and their version, this build's
 * `VIDEO_OUTSIDE_US_WORDING_VERSION`; "Accept and turn on" sends that version, which the server
 * checks against its own and records and audits (who, when, which words). When the server's
 * current words are not the ones this build shows (the console rolled out apart, or the tab was
 * open across a deploy) there is no Accept: a note asks for a reload, and an open dialog closes.
 * Turning off is reversible and saves at once. When the words changed since
 * they were accepted (`wordingOutdated`) the switch reads off and a notice offers the new words.
 * Per-child guardian consent (the AI yes and the Video analysis yes) is checked by the server on
 * every call, whatever this switch says.
 */
export function AiVideoOutsideUsCard({ settings }: { settings: AiSettings }) {
  const t = useT();
  const tn = useTn();
  const update = useUpdateAiSettings();
  const [wordsOpen, setWordsOpen] = useState(false);
  const video = settings.videoOutsideUs;
  const state = videoOutsideUsState(video);
  const label = t("setting.ai.video.ask.outsideUs");

  const saveOff = () =>
    update.mutate(videoOutsideUsBody(settings, false), {
      onSuccess: () => notify.success(t("console.ai.videoOutsideUs.savedOff")),
      onError: (e) => notify.danger(errorSentence(e)),
    });

  // The dialog waits on this; a refusal toasts and rejects, so the dialog stays open.
  const acceptWords = async () => {
    try {
      await update.mutateAsync(videoOutsideUsBody(settings, true));
    } catch (e) {
      notify.danger(errorSentence(e));
      throw e;
    }
    notify.success(t("console.ai.videoOutsideUs.savedOn"));
  };

  const onChange = (next: boolean) => {
    const action = videoOutsideUsAction(settings, next);
    if (action === "open_words") setWordsOpen(true);
    else if (action === "save_off") saveOff();
  };

  return (
    <section
      aria-label={label}
      className="space-y-3 rounded-surface border border-separator px-4 py-3"
      data-testid="ai-video-outside-us"
    >
      <SettingSwitch
        description={t("console.ai.videoOutsideUs.hint")}
        isDisabled={
          !settings.canManage ||
          update.isPending ||
          (!video.on && !canTurnOnVideoOutsideUs(settings))
        }
        isSelected={video.on}
        label={label}
        name="ai.video.ask.outsideUs"
        onChange={onChange}
      />

      {/* The state in words with an icon, never colour alone. */}
      {state === "on" ? (
        <p className="type-small inline-flex items-start gap-1.5" role="status">
          <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-(--mark)" />
          {t("console.ai.videoOutsideUs.on")}
        </p>
      ) : state === "off" ? (
        <p className="type-small text-muted" role="status">
          {t("console.ai.videoOutsideUs.off")}
        </p>
      ) : (
        <Notice
          actions={
            canTurnOnVideoOutsideUs(settings) ? (
              <Button
                className="min-h-11 sm:min-h-9"
                size="sm"
                variant="secondary"
                onPress={() => setWordsOpen(true)}
              >
                {t("console.ai.videoOutsideUs.review")}
              </Button>
            ) : null
          }
          data-testid="ai-video-outside-us-outdated"
          kind="warning"
        >
          {t("console.ai.videoOutsideUs.outdated")}
        </Notice>
      )}

      {videoWordsNeedReload(settings) ? (
        <Notice
          actions={
            <Button
              className="min-h-11 sm:min-h-9"
              size="sm"
              variant="secondary"
              onPress={() => window.location.reload()}
            >
              {t("console.error.reload")}
            </Button>
          }
          data-testid="ai-video-outside-us-reload"
          kind="warning"
        >
          {t("console.ai.videoOutsideUs.reloadWords")}
        </Notice>
      ) : null}

      {!settings.enabled ? (
        <Notice kind="info">{t("console.ai.videoOutsideUs.aiOff")}</Notice>
      ) : null}

      {settings.canManage ? null : (
        <p className="type-small text-muted">{t("console.assistant.error.askAdmin")}</p>
      )}

      <ConfirmDialog
        // Only while this page shows the server's current words: a refetch that names newer
        // words closes it, and the reload note takes its place.
        isOpen={wordsOpen && canTurnOnVideoOutsideUs(settings)}
        spec={{
          title: t("console.ai.videoOutsideUs.dialogTitle"),
          body: (
            <div className="space-y-3" data-testid="ai-video-outside-us-words">
              <p>{t("console.ai.videoOutsideUs.dialogLead")}</p>
              <p className="text-foreground">{tn("setting.ai.video.ask.outsideUs.description")}</p>
              <p>
                {t("console.ai.videoOutsideUs.version")}{" "}
                <span className="font-mono" dir="ltr">
                  {VIDEO_OUTSIDE_US_WORDING_VERSION}
                </span>
              </p>
            </div>
          ),
          confirmLabel: tn("console.ai.videoOutsideUs.accept"),
          tone: "default",
        }}
        onConfirm={acceptWords}
        onOpenChange={setWordsOpen}
      />
    </section>
  );
}
