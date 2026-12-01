import type { NewPhoneCodeView } from "@academorix/api";
import {
  useAddStreamCamera,
  useCancelPhoneCode,
  useCreatePhoneCode,
  usePhoneCode,
  useStreamCamera,
} from "@academorix/api/react";
import { ArrowsRotateRight, CircleCheck, Clock } from "@gravity-ui/icons";
import { Button, Input, Label, ProgressBar, Spinner, TextField } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { StepProgress, type StepProgressStep } from "@/components/platform/step-progress";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { formatInZone } from "../../datetime";
import { PickSelect } from "../../development/kit";
import { clockLeft, percentLeft } from "./camera-words";
import { CodeBoxes } from "./pair-recorder";
import { canAddStream, codeRanOut, phoneStep } from "./stream-words";

/*
 * "Use a phone on a tripod" (ACA-2830, board VenueCameraAdd). Step 1 is opening Academorix on the phone and choosing
 * Camera in the menu; step 2 shows a one-time code (10 minutes, once, this venue only; polled every 2 seconds while it
 * waits for the phone); step 3 names the paired phone and says which space it watches ("Add the camera"). A phone
 * records only when a coach presses Record in the app for a session with recording switched on, and only while the
 * consent gate arms it: it never follows the calendar by itself. Closing the dialog while the code waits cancels it.
 */

export function PhoneCamera({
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
  const create = useCreatePhoneCode();
  const cancel = useCancelPhoneCode();
  const [made, setMade] = useState<NewPhoneCodeView | null>(null);
  const live = usePhoneCode(made?.codeId ?? null);
  const state = live.data?.state ?? made?.state ?? "waiting";
  const cameraId = live.data?.cameraId ?? null;
  const step = phoneStep(state, cameraId);
  const asked = useRef(false);
  const latest = useRef({ made, state, cancel });
  useEffect(() => {
    latest.current = { made, state, cancel };
  });
  useEffect(
    () => () => {
      const { made: m, state: s, cancel: c } = latest.current;
      if (m && s === "waiting") void c.mutateAsync({ codeId: m.codeId }).catch(() => null);
    },
    [],
  );

  const newCode = async () => {
    try {
      setMade(await create.mutateAsync({ venueId }));
    } catch (e) {
      notify.apiError(e);
    }
  };

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void newCode();
  });

  const steps: StepProgressStep[] = [
    { id: "open", label: t("console.venueCameras.phone.step.open"), status: "done" },
    {
      id: "code",
      label: t("console.venueCameras.phone.step.code"),
      status: step === "code" ? "current" : "done",
    },
    {
      id: "name",
      label: t("console.venueCameras.phone.step.name"),
      status: step === "name" ? "current" : "upcoming",
    },
  ];

  return (
    <div className="flex min-h-[520px] flex-col md:flex-row">
      <aside className="border-b border-separator p-6 md:w-64 md:border-b-0 md:border-e">
        <h2 className="type-dialog-title mb-1">{t("console.venueCameras.phone.title")}</h2>
        <p className="type-small mb-6 text-muted">{venueName}</p>
        <StepProgress
          ariaLabel={t("console.venueCameras.phone.stepsLabel")}
          labels={{
            done: t("console.venueCameras.stepDone"),
            toFinish: t("console.venueCameras.stepToFinish"),
          }}
          steps={steps}
        />
      </aside>
      <section className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
        {step === "name" && cameraId ? (
          <NamePhone cameraId={cameraId} spaces={spaces} onDone={onDone} />
        ) : (
          <PhoneCode
            busy={create.isPending}
            made={made}
            secondsLeft={live.data?.secondsLeft ?? made?.secondsLeft ?? 0}
            state={state}
            onCancel={onDone}
            onNewCode={() => void newCode()}
          />
        )}
      </section>
    </div>
  );
}

function PhoneCode({
  made,
  state,
  secondsLeft,
  busy,
  onNewCode,
  onCancel,
}: {
  made: NewPhoneCodeView | null;
  state: NewPhoneCodeView["state"];
  secondsLeft: number;
  busy: boolean;
  onNewCode: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const { timezone: timeZone } = useAcademyDefaults();
  if (!made) return <Spinner aria-label={t("console.venueCameras.code.making")} />;
  if (codeRanOut(state, secondsLeft))
    return (
      <>
        <h3 className="type-stage-heading">{t("console.venueCameras.expired.heading")}</h3>
        <p className="type-body max-w-md text-muted">
          {t("console.venueCameras.phone.expiredWhy")}
        </p>
        <CodeBoxes code={made.code} expired />
        <StatusChip
          icon={Clock}
          label={t("console.venueCameras.expired.at", {
            time: formatInZone(made.expiresAt, timeZone, { hour: "2-digit", minute: "2-digit" }),
          })}
          tone="danger"
        />
        <div className="flex gap-2">
          <Button isDisabled={busy} variant="primary" onPress={onNewCode}>
            <ArrowsRotateRight aria-hidden className="size-4" />
            {t("console.venueCameras.code.new")}
          </Button>
          <Button variant="secondary" onPress={onCancel}>
            {t("console.venueCameras.cancel")}
          </Button>
        </div>
      </>
    );
  return (
    <>
      <h3 className="type-stage-heading">{t("console.venueCameras.phone.heading")}</h3>
      <p className="type-body max-w-md text-muted">{t("console.venueCameras.phone.why")}</p>
      <CodeBoxes code={made.code} expired={false} />
      <div className="flex w-full max-w-sm flex-col gap-1">
        <ProgressBar
          aria-label={t("console.venueCameras.code.validFor")}
          value={percentLeft(secondsLeft)}
        >
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
        <span className="type-small flex justify-between text-muted">
          <span>{t("console.venueCameras.code.validFor")}</span>
          <span className="tabular-nums text-foreground">
            {t("console.venueCameras.code.left", { time: clockLeft(secondsLeft) })}
          </span>
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="type-small inline-flex items-center gap-2 rounded-control border border-separator px-3 py-1.5">
          <Spinner aria-hidden size="sm" />
          {t("console.venueCameras.phone.waiting")}
        </span>
        <Button isDisabled={busy} variant="ghost" onPress={onNewCode}>
          <ArrowsRotateRight aria-hidden className="size-4" />
          {t("console.venueCameras.code.new")}
        </Button>
      </div>
    </>
  );
}

function NamePhone({
  cameraId,
  spaces,
  onDone,
}: {
  cameraId: string;
  spaces: readonly { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useT();
  const cam = useStreamCamera(cameraId);
  const add = useAddStreamCamera();
  const [name, setName] = useState("");
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const camera = cam.data;
  const ready =
    !!camera &&
    name.trim().length > 0 &&
    spaceId !== null &&
    canAddStream("phone", camera.setup) &&
    !add.isPending;

  const save = async () => {
    if (!camera || !spaceId) return;
    try {
      await add.mutateAsync({ cameraId, version: camera.version, name: name.trim(), spaceId });
      notify.success(t("console.venueCameras.stream.added", { camera: name.trim() }));
      onDone();
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="flex w-full max-w-md flex-col items-center gap-5">
      <StatusChip
        icon={CircleCheck}
        label={t("console.venueCameras.phone.paired")}
        tone="success"
      />
      <h3 className="type-stage-heading">{t("console.venueCameras.phone.nameHeading")}</h3>
      <p className="type-body text-muted">{t("console.venueCameras.phone.nameWhy")}</p>
      <div className="flex w-full flex-col gap-4 text-start">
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
      </div>
      <div className="flex gap-2">
        <Button isDisabled={!ready} variant="primary" onPress={() => void save()}>
          {t("console.venueCameras.stream.add")}
        </Button>
        <Button variant="secondary" onPress={onDone}>
          {t("console.venueCameras.cancel")}
        </Button>
      </div>
    </div>
  );
}
