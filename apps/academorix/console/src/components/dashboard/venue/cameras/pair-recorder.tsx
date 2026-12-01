import type { NewRecorderCodeView } from "@academorix/api";
import {
  useAddRecorderCameras,
  useCancelRecorderCode,
  useCreateRecorderCode,
  useRecorderCode,
  useVenueCameras,
} from "@academorix/api/react";
import { ArrowsRotateRight, CircleCheck, CircleInfo, Clock, Video } from "@gravity-ui/icons";
import { Button, Checkbox, Input, Label, ProgressBar, Spinner, TextField } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { Notice } from "@/components/platform/notice";
import { notify } from "@/components/platform/notify";
import { StatusChip } from "@/components/platform/status";
import { StepProgress, type StepProgressStep } from "@/components/platform/step-progress";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { formatInZone } from "../../datetime";
import { PickSelect } from "../../development/kit";
import { clockLeft, codeSymbols, percentLeft } from "./camera-words";

/*
 * "Pair a recorder" (ACA-2832, board VenueCameraAdd: waiting for the recorder, the code ran out, the recorder found
 * its cameras). Step 1 is the box being on at the venue; step 2 shows a one-time code (10 minutes, once, this venue
 * only) and waits for the recorder (the code is polled every 2 seconds); step 3 lists the cameras the recorder found
 * and adds the chosen ones, each named and watching a space. Closing the dialog while it waits cancels the code.
 */

type Step = "code" | "cameras";

export function PairRecorder({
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
  const create = useCreateRecorderCode();
  const cancel = useCancelRecorderCode();
  const [made, setMade] = useState<NewRecorderCodeView | null>(null);
  const live = useRecorderCode(made?.codeId ?? null);
  const state = live.data?.state ?? made?.state ?? "waiting";
  const recorderId = live.data?.recorderId ?? null;
  const step: Step = state === "paired" && recorderId ? "cameras" : "code";
  const asked = useRef(false);
  // Closing the dialog while the code still waits cancels it (the box can no longer use it).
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

  const close = () => onDone();

  const steps: StepProgressStep[] = [
    { id: "on", label: t("console.venueCameras.step.on"), status: "done" },
    {
      id: "code",
      label: t("console.venueCameras.step.code"),
      status: step === "code" ? "current" : "done",
    },
    {
      id: "cameras",
      label: t("console.venueCameras.step.cameras"),
      status: step === "cameras" ? "current" : "upcoming",
    },
  ];

  return (
    <div className="flex min-h-[520px] flex-col md:flex-row">
      <aside className="border-b border-separator p-6 md:w-64 md:border-b-0 md:border-e">
        <h2 className="type-dialog-title mb-1">{t("console.venueCameras.pairDialog.title")}</h2>
        <p className="type-small mb-6 text-muted">{venueName}</p>
        <StepProgress
          ariaLabel={t("console.venueCameras.stepsLabel")}
          labels={{
            done: t("console.venueCameras.stepDone"),
            toFinish: t("console.venueCameras.stepToFinish"),
          }}
          steps={steps}
        />
      </aside>
      <section className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
        {step === "cameras" && recorderId ? (
          <ChooseCameras
            recorderId={recorderId}
            spaces={spaces}
            venueId={venueId}
            onDone={onDone}
          />
        ) : (
          <CodeStep
            busy={create.isPending}
            made={made}
            secondsLeft={live.data?.secondsLeft ?? made?.secondsLeft ?? 0}
            state={state}
            venueName={venueName}
            onCancel={close}
            onNewCode={() => void newCode()}
          />
        )}
      </section>
    </div>
  );
}

/** A one-time code as six boxes (three, a dash, three), read out whole by a screen reader. Also the phone dialog's. */
export function CodeBoxes({ code, expired }: { code: string; expired: boolean }) {
  const t = useT();
  const symbols = codeSymbols(code);
  return (
    <p
      aria-label={t("console.venueCameras.code.label", { code })}
      className="flex items-center gap-2"
      dir="ltr"
    >
      {symbols.map((s, i) => (
        <span key={`${i}-${s}`} className="contents">
          {i === 3 ? (
            <span aria-hidden className="type-heading-2 text-muted">
              –
            </span>
          ) : null}
          <span
            aria-hidden
            className={`grid h-14 w-12 place-items-center rounded-control border bg-surface type-heading-2 font-semibold tabular-nums ${
              expired ? "border-danger text-muted" : "border-separator text-foreground"
            }`}
          >
            {s}
          </span>
        </span>
      ))}
    </p>
  );
}

function CodeStep({
  made,
  state,
  secondsLeft,
  venueName,
  busy,
  onNewCode,
  onCancel,
}: {
  made: NewRecorderCodeView | null;
  state: string;
  secondsLeft: number;
  venueName: string;
  busy: boolean;
  onNewCode: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const { timezone: timeZone } = useAcademyDefaults();
  if (!made) return <Spinner aria-label={t("console.venueCameras.code.making")} />;
  const ranOut = state === "expired" || state === "cancelled" || secondsLeft <= 0;
  if (ranOut)
    return (
      <>
        <h3 className="type-stage-heading">{t("console.venueCameras.expired.heading")}</h3>
        <p className="type-body max-w-md text-muted">{t("console.venueCameras.expired.why")}</p>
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
      <h3 className="type-stage-heading">{t("console.venueCameras.code.heading")}</h3>
      <p className="type-body max-w-md text-muted">
        {t("console.venueCameras.code.why", { venue: venueName })}
      </p>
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
          {t("console.venueCameras.code.waiting")}
        </span>
        <Button isDisabled={busy} variant="ghost" onPress={onNewCode}>
          <ArrowsRotateRight aria-hidden className="size-4" />
          {t("console.venueCameras.code.new")}
        </Button>
      </div>
      <Notice icon={CircleInfo} kind="info" layout="card">
        {t("console.venueCameras.code.note")}
      </Notice>
    </>
  );
}

interface Pick {
  on: boolean;
  name: string;
  spaceId: string | null;
}

function ChooseCameras({
  venueId,
  recorderId,
  spaces,
  onDone,
}: {
  venueId: string;
  recorderId: string;
  spaces: readonly { id: string; name: string }[];
  onDone: () => void;
}) {
  const t = useT();
  const list = useVenueCameras(venueId);
  const add = useAddRecorderCameras();
  const recorder = list.data?.recorders.find((r) => r.id === recorderId) ?? null;
  const found = (recorder?.found ?? []).filter((f) => !f.added);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const refetch = list.refetch;

  // The recorder reports what it found within a poll (30 seconds): ask again every 5 seconds until it has.
  useEffect(() => {
    if (found.length) return;
    const id = setInterval(() => void refetch(), 5000);
    return () => clearInterval(id);
  }, [found.length, refetch]);

  const pickOf = (id: string, i: number, label: string | null): Pick =>
    picks[id] ?? {
      on: true,
      name: label ?? t("console.venueCameras.found.unnamed", { n: i + 1 }),
      spaceId: null,
    };
  const chosen = found
    .map((f, i) => ({
      f,
      p: pickOf(f.id, i, [f.manufacturer, f.model].filter(Boolean).join(" ") || null),
    }))
    .filter((x) => x.p.on);
  const ready = chosen.length > 0 && chosen.every((x) => x.p.name.trim() && x.p.spaceId);

  const save = async () => {
    try {
      const out = await add.mutateAsync({
        recorderId,
        cameras: chosen.map((x) => ({
          foundId: x.f.id,
          name: x.p.name.trim(),
          spaceId: x.p.spaceId ?? "",
        })),
      });
      notify.success(t("console.venueCameras.toast.added", { count: out.cameras.length }));
      onDone();
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <div className="flex w-full max-w-2xl flex-col items-center gap-5">
      <StatusChip
        icon={CircleCheck}
        label={t("console.venueCameras.found.paired")}
        tone="success"
      />
      <h3 className="type-stage-heading">{recorder?.name ?? ""}</h3>
      {found.length ? (
        <p className="type-body text-muted">
          {t("console.venueCameras.found.why", { count: found.length })}
        </p>
      ) : (
        <Notice kind="loading" layout="card">
          {t("console.venueCameras.found.looking")}
        </Notice>
      )}
      <ul className="flex w-full flex-col gap-3">
        {found.map((f, i) => {
          const p = pickOf(f.id, i, [f.manufacturer, f.model].filter(Boolean).join(" ") || null);
          const set = (patch: Partial<Pick>) =>
            setPicks((all) => ({ ...all, [f.id]: { ...p, ...patch } }));
          return (
            <li
              key={f.id}
              className="flex flex-col items-stretch gap-2 text-start sm:flex-row sm:items-end"
            >
              <Checkbox
                aria-label={t("console.venueCameras.found.pick", { camera: p.name })}
                className="sm:mb-2"
                isSelected={p.on}
                onChange={(on) => set({ on })}
              >
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
              </Checkbox>
              <span
                aria-hidden
                className="hidden size-9 place-items-center rounded-control bg-surface-secondary text-muted sm:grid"
              >
                <Video className="size-4" />
              </span>
              <TextField
                className="flex-1"
                isDisabled={!p.on}
                value={p.name}
                onChange={(name) => set({ name })}
              >
                <Label>{t("console.venueCameras.field.name")}</Label>
                <Input maxLength={60} />
              </TextField>
              <PickSelect
                className="w-full sm:w-56"
                label={t("console.venueCameras.field.space")}
                options={spaces.map((s) => ({ id: s.id, label: s.name }))}
                value={p.spaceId}
                onChange={(spaceId) => set({ spaceId })}
              />
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2">
        <Button isDisabled={!ready || add.isPending} variant="primary" onPress={() => void save()}>
          {t("console.venueCameras.found.add", { count: chosen.length })}
        </Button>
        <Button variant="secondary" onPress={onDone}>
          {t("console.venueCameras.found.later")}
        </Button>
      </div>
    </div>
  );
}
