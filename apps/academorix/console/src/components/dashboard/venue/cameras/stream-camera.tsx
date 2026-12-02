import type { StreamCameraView, StreamKeyView } from "@academorix/api";
import {
  useAddStreamCamera,
  useCreateStreamCamera,
  useShowStreamKey,
  useStreamCamera,
} from "@academorix/api/react";
import {
  ArrowsRotateRight,
  CircleCheck,
  CircleExclamation,
  Copy,
  Eye,
  EyeSlash,
  Lock,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Input, Label, Spinner, TextField } from "@heroui/react";
import { useState } from "react";

import { copyText } from "@/components/platform/copy-text";
import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import { PickSelect } from "../../development/kit";
import { canAddStream, maskKey, setupChip } from "./stream-words";

/*
 * "Connect a camera that sends its own stream" (ACA-2830, board VenueCameraAdd). The person names the camera and says
 * which space it watches, then gets the camera's own encrypted address and key (RTMPS, and SRT for a camera that only
 * speaks SRT) to paste into the camera's streaming settings. The key is answered ONCE by the server (`showStreamKey`)
 * and lives only in this dialog's state: masked until Show, copied on request, gone when the dialog closes (it is
 * never put in the query cache, storage or a log). "Get a new key" makes a new key and switches the old one off at once.
 * The camera is a draft until its first picture arrives (polled every 3 seconds); then "Add the camera" adds it to the
 * venue's cameras. Nothing records until a session has recording switched on and the consent gate arms it.
 */

export function StreamCamera({
  venueId,
  venueName,
  spaces,
  onDone,
}: {
  venueId: string;
  venueName: string;
  spaces: readonly { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useT();
  const create = useCreateStreamCamera();
  const showKey = useShowStreamKey();
  const add = useAddStreamCamera();
  const [name, setName] = useState("");
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [made, setMade] = useState<StreamCameraView | null>(null);
  const [key, setKey] = useState<StreamKeyView | null>(null);
  const [replacing, setReplacing] = useState(false);
  const live = useStreamCamera(made?.id ?? null);
  const camera = live.data ?? made;
  const chip = setupChip(camera?.setup);
  const named = name.trim().length > 0 && spaceId !== null;

  const start = async () => {
    if (!spaceId) return;
    try {
      const cam = await create.mutateAsync({ venueId, name: name.trim(), spaceId });
      setMade(cam);
      setKey(await showKey.mutateAsync({ cameraId: cam.id, replace: false }));
    } catch (e) {
      notify.apiError(e);
    }
  };

  const firstKey = async () => {
    if (!camera) return;
    try {
      setKey(await showKey.mutateAsync({ cameraId: camera.id, replace: false }));
    } catch (e) {
      notify.apiError(e);
    }
  };

  const newKey = async () => {
    if (!camera) return;
    try {
      setKey(await showKey.mutateAsync({ cameraId: camera.id, replace: true }));
      setReplacing(false);
      notify.success(t("console.venueCameras.stream.newKeyDone"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  const save = async () => {
    if (!camera || !spaceId) return;
    try {
      await add.mutateAsync({
        cameraId: camera.id,
        version: camera.version,
        name: name.trim(),
        spaceId,
      });
      notify.success(t("console.venueCameras.stream.added", { camera: name.trim() }));
      onDone();
    } catch (e) {
      notify.apiError(e);
    }
  };

  const ready = !!camera && named && canAddStream("own_stream", camera.setup) && !add.isPending;

  return (
    <div className="flex flex-col">
      <header className="flex items-start gap-3 border-b border-separator px-6 py-4">
        <Button
          isIconOnly
          aria-label={t("console.venueCameras.add.close")}
          size="sm"
          variant="ghost"
          onPress={onDone}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
        <div className="min-w-0">
          <h2 className="type-dialog-title">{t("console.venueCameras.stream.title")}</h2>
          <p className="type-small text-muted">{venueName}</p>
        </div>
      </header>
      <div className="flex flex-col md:flex-row">
        <section className="flex flex-1 flex-col gap-5 p-6">
          <div className="flex flex-col gap-1">
            <h3 className="type-stage-heading">{t("console.venueCameras.stream.heading")}</h3>
            <p className="type-small text-muted">{t("console.venueCameras.stream.why")}</p>
          </div>
          {key ? (
            <>
              {key.rtmps ? (
                <>
                  <SecretRow
                    label={t("console.venueCameras.stream.address")}
                    secret={false}
                    value={key.rtmps.url}
                  />
                  <SecretRow
                    label={t("console.venueCameras.stream.key")}
                    secret
                    value={key.rtmps.key}
                  />
                </>
              ) : null}
              {key.srt ? (
                <SecretRow
                  label={t("console.venueCameras.stream.srt")}
                  secret
                  value={key.srt.url}
                />
              ) : null}
              <Notice icon={Lock} kind="warning" layout="card">
                {t("console.venueCameras.stream.once")}
              </Notice>
              {replacing ? (
                <Notice kind="warning" layout="card">
                  <span className="flex flex-col gap-3">
                    <span>{t("console.venueCameras.stream.newKeyWarn")}</span>
                    <span className="flex gap-2">
                      <Button
                        isDisabled={showKey.isPending}
                        size="sm"
                        variant="danger"
                        onPress={() => void newKey()}
                      >
                        {t("console.venueCameras.stream.newKeyConfirm")}
                      </Button>
                      <Button size="sm" variant="secondary" onPress={() => setReplacing(false)}>
                        {t("console.venueCameras.cancel")}
                      </Button>
                    </span>
                  </span>
                </Notice>
              ) : (
                <div>
                  <Button variant="ghost" onPress={() => setReplacing(true)}>
                    <ArrowsRotateRight aria-hidden className="size-4" />
                    {t("console.venueCameras.stream.newKey")}
                  </Button>
                </div>
              )}
            </>
          ) : camera && camera.keyShownAt ? (
            // The key was shown once but its answer never reached this dialog: only a new key can be seen now.
            <Notice kind="warning" layout="card">
              <span className="flex flex-col gap-3">
                <span>{t("console.venueCameras.stream.newKeyWarn")}</span>
                <span className="flex gap-2">
                  <Button
                    isDisabled={showKey.isPending}
                    size="sm"
                    variant="danger"
                    onPress={() => void newKey()}
                  >
                    {t("console.venueCameras.stream.newKeyConfirm")}
                  </Button>
                </span>
              </span>
            </Notice>
          ) : camera ? (
            // The camera was made but its key was not answered (a refused request): ask for its first view again.
            <div>
              <Button
                isDisabled={showKey.isPending}
                variant="secondary"
                onPress={() => void firstKey()}
              >
                <Copy aria-hidden className="size-4" />
                {t("console.venueCameras.add.stream.action")}
              </Button>
            </div>
          ) : (
            <Notice kind="info" layout="card">
              {t("console.venueCameras.stream.nameFirst")}
            </Notice>
          )}
        </section>
        <aside className="flex flex-col gap-4 border-t border-separator p-6 md:w-96 md:border-s md:border-t-0">
          <h3 className="type-body font-semibold text-foreground">
            {t("console.venueCameras.stream.about")}
          </h3>
          <TextField className="w-full" value={name} onChange={setName}>
            <Label>{t("console.venueCameras.field.name")}</Label>
            <Input maxLength={60} />
          </TextField>
          <PickSelect
            className="w-full"
            label={t("console.venueCameras.field.space")}
            options={spaces.map((s) => ({ id: s.id, label: s.name }))}
            value={spaceId}
            onChange={setSpaceId}
          />
          {camera ? (
            <div className="flex flex-col gap-2">
              <span className="type-small font-medium text-foreground">
                {t("console.venueCameras.stream.status")}
              </span>
              {chip.busy ? (
                <span className="type-small inline-flex items-center gap-2 rounded-control border border-separator bg-surface-secondary px-3 py-2">
                  <Spinner aria-hidden size="sm" />
                  {t("console.venueCameras.stream.setup.waiting")}
                </span>
              ) : (
                <StatusChip
                  icon={chip.tone === "danger" ? CircleExclamation : CircleCheck}
                  label={
                    chip.key === "expired"
                      ? t("console.venueCameras.stream.setup.expired")
                      : chip.key === "added"
                        ? t("console.venueCameras.stream.setup.added")
                        : t("console.venueCameras.stream.setup.picture")
                  }
                  tone={chip.tone}
                />
              )}
              <p className="type-small text-muted">
                {chip.key === "expired"
                  ? t("console.venueCameras.stream.expiredWhy")
                  : t("console.venueCameras.stream.statusWhy")}
              </p>
            </div>
          ) : null}
          <div className="mt-auto flex justify-end gap-2">
            <Button variant="secondary" onPress={onDone}>
              {t("console.venueCameras.cancel")}
            </Button>
            {camera ? (
              <Button isDisabled={!ready} variant="primary" onPress={() => void save()}>
                {t("console.venueCameras.stream.add")}
              </Button>
            ) : (
              <Button
                isDisabled={!named || create.isPending || showKey.isPending}
                variant="primary"
                onPress={() => void start()}
              >
                <Copy aria-hidden className="size-4" />
                {t("console.venueCameras.add.stream.action")}
              </Button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

/** One address or key to paste into the camera: left to right, masked until Show when secret, with Copy. */
function SecretRow({ label, value, secret }: { label: string; value: string; secret: boolean }) {
  const t = useT();
  const [shown, setShown] = useState(!secret);
  return (
    <div className="flex flex-col gap-1">
      <span className="type-small font-medium text-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <code
          className="type-body min-w-0 flex-1 truncate rounded-control border border-separator bg-surface px-3 py-2 font-mono"
          dir="ltr"
        >
          {shown ? value : maskKey(value)}
        </code>
        {secret ? (
          <Button
            aria-label={
              shown
                ? t("console.venueCameras.stream.hideLabel", { label })
                : t("console.venueCameras.stream.showLabel", { label })
            }
            variant="ghost"
            onPress={() => setShown((s) => !s)}
          >
            {shown ? (
              <EyeSlash aria-hidden className="size-4" />
            ) : (
              <Eye aria-hidden className="size-4" />
            )}
            {shown ? t("console.venueCameras.stream.hide") : t("console.venueCameras.stream.show")}
          </Button>
        ) : null}
        <Button
          aria-label={t("console.venueCameras.stream.copyLabel", { label })}
          variant="secondary"
          onPress={async () => {
            if (await copyText(value))
              notify.success(t("console.venueCameras.stream.copied", { label }));
            else notify.danger(t("console.venueCameras.stream.copyFailed"));
          }}
        >
          <Copy aria-hidden className="size-4" />
          {t("console.venueCameras.stream.copy")}
        </Button>
      </div>
    </div>
  );
}
