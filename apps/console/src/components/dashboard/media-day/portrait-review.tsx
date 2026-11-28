import { useTrack } from "@academorix/analytics/react";
import {
  PORTRAIT_RETURN_REASONS,
  PORTRAIT_REVIEW_STEP,
  type PortraitReturnReason,
  type PortraitReviewAction,
  type PortraitReviewInput,
  type PortraitReviewStatus,
  type PortraitUse,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Checkbox, Chip, Label, Radio, RadioGroup } from "@heroui/react";
import { useId, useState } from "react";

import { useT } from "@/lib/i18n";

/*
 * Media day (MD-5, ACA-1101): the review of a studio portrait. The coach passes it to the family or
 * sends it back with a reason; then the athlete's own guardian (an adult athlete for themselves)
 * approves or declines it. Every status is an icon plus words (never colour alone). The buttons are
 * the actions the server offers this person (`portraitReviewActionsFor` on the service): nothing is
 * recomputed here, and a family never sees a portrait the coach has not passed.
 */

type Tone = "default" | "accent" | "success" | "warning" | "danger";

const STATUS: Readonly<
  Record<PortraitReviewStatus, { tone: Tone; icon: typeof CircleInfo; label: AcademorixMessageKey }>
> = {
  awaiting_coach: { tone: "default", icon: Clock, label: "mediaday.review.status.awaitingCoach" },
  coach_returned: {
    tone: "warning",
    icon: TriangleExclamation,
    label: "mediaday.review.status.coachReturned",
  },
  awaiting_family: {
    tone: "accent",
    icon: CircleInfo,
    label: "mediaday.review.status.awaitingFamily",
  },
  approved: { tone: "success", icon: CircleCheck, label: "mediaday.review.status.approved" },
  declined: { tone: "danger", icon: CircleExclamation, label: "mediaday.review.status.declined" },
};

const ACTION_LABEL: Readonly<Record<PortraitReviewAction, AcademorixMessageKey>> = {
  coach_approve: "mediaday.review.action.coachApprove",
  coach_return: "mediaday.review.action.coachReturn",
  family_approve: "mediaday.review.action.familyApprove",
  family_decline: "mediaday.review.action.familyDecline",
};

const REASON_LABEL: Readonly<Record<PortraitReturnReason, AcademorixMessageKey>> = {
  likeness: "mediaday.review.reason.likeness",
  age_look: "mediaday.review.reason.ageLook",
  kit: "mediaday.review.reason.kit",
  light_or_background: "mediaday.review.reason.lightOrBackground",
  other: "mediaday.review.reason.other",
};

const FLAG_LABEL: Readonly<Record<string, AcademorixMessageKey>> = {
  likeness_borderline: "mediaday.review.flag.likeness",
  age_borderline: "mediaday.review.flag.age",
  kit_borderline: "mediaday.review.flag.kit",
};

/** Where the portrait stands in its review, as an icon and words. */
export function PortraitReviewChip({ status }: { status: PortraitReviewStatus }) {
  const t = useT();
  const { tone, icon: I, label } = STATUS[status];
  return (
    <Chip color={tone} data-slot="portrait-review-status" size="sm" variant="soft">
      <I aria-hidden className="size-3" />
      <Chip.Label>{t(label)}</Chip.Label>
    </Chip>
  );
}

/** Where an approved portrait may be used, from the server's answer (`portraitUseFor`). */
export function PortraitUseNote({ use }: { use: PortraitUse }) {
  const t = useT();
  if (!use.academy) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 type-small" data-slot="portrait-use">
      <li className="inline-flex items-center gap-1.5 text-foreground">
        <CircleCheck aria-hidden className="size-3.5" />
        {t("mediaday.review.use.academy")}
      </li>
      <li className="inline-flex items-center gap-1.5 text-muted">
        {use.public ? (
          <CircleCheck aria-hidden className="size-3.5" />
        ) : (
          <CircleInfo aria-hidden className="size-3.5" />
        )}
        {t(use.public ? "mediaday.review.use.public" : "mediaday.review.use.notPublic")}
      </li>
    </ul>
  );
}

/**
 * The review buttons for one portrait. `actions` is what the server offers this person; `flags` are
 * the borderline checks the coach must tick one by one before passing it; sending back asks for a
 * reason from a closed list (never free text about a child's face).
 */
export function PortraitReviewActions({
  actions,
  flags = [],
  busy = false,
  onAct,
}: {
  actions: readonly PortraitReviewAction[];
  flags?: readonly string[];
  busy?: boolean;
  onAct: (input: PortraitReviewInput) => void;
}) {
  const t = useT();
  const track = useTrack();
  const id = useId();
  const [acknowledged, setAcknowledged] = useState<readonly string[]>([]);
  const [reason, setReason] = useState<PortraitReturnReason | null>(null);
  const [returning, setReturning] = useState(false);
  if (actions.length === 0) return null;

  const allTicked = flags.every((f) => acknowledged.includes(f));
  const act = (input: PortraitReviewInput) => {
    track("media_day_portrait", { step: PORTRAIT_REVIEW_STEP[input.action], surface: "console" });
    onAct(input);
  };

  return (
    <section
      aria-label={t("mediaday.review.actionsLabel")}
      className="flex flex-col gap-3"
      data-slot="portrait-review-actions"
    >
      {actions.includes("coach_approve") && flags.length > 0 ? (
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="type-small mb-1 font-semibold text-foreground">
            {t("mediaday.review.flagsTitle")}
          </legend>
          {flags.map((f) => (
            <Checkbox
              key={f}
              isDisabled={busy}
              isSelected={acknowledged.includes(f)}
              onChange={(on) =>
                setAcknowledged((cur) => (on ? [...cur, f] : cur.filter((x) => x !== f)))
              }
            >
              <Checkbox.Content className="min-h-11 sm:min-h-8">
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label>{t(FLAG_LABEL[f] ?? "mediaday.review.flag.other")}</Label>
              </Checkbox.Content>
            </Checkbox>
          ))}
        </fieldset>
      ) : null}

      {returning ? (
        <RadioGroup
          aria-labelledby={`${id}-reason`}
          isDisabled={busy}
          value={reason ?? ""}
          onChange={(v) => setReason(v as PortraitReturnReason)}
        >
          <Label id={`${id}-reason`}>{t("mediaday.review.reasonLabel")}</Label>
          {PORTRAIT_RETURN_REASONS.map((r) => (
            <Radio key={r} value={r}>
              <Radio.Content className="min-h-11 sm:min-h-8">
                <Radio.Control>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{t(REASON_LABEL[r])}</Label>
              </Radio.Content>
            </Radio>
          ))}
        </RadioGroup>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {returning ? (
          <>
            <Button
              isDisabled={busy || !reason}
              variant="primary"
              onPress={() => reason && act({ action: "coach_return", reason })}
            >
              {t("mediaday.review.action.confirmReturn")}
            </Button>
            <Button isDisabled={busy} variant="tertiary" onPress={() => setReturning(false)}>
              {t("mediaday.review.action.keep")}
            </Button>
          </>
        ) : (
          actions.map((a) => (
            <Button
              key={a}
              isDisabled={busy || (a === "coach_approve" && !allTicked)}
              variant={a === "coach_approve" || a === "family_approve" ? "primary" : "secondary"}
              onPress={() => {
                if (a === "coach_return") setReturning(true);
                else if (a === "coach_approve") act({ action: a, acknowledged });
                else act({ action: a });
              }}
            >
              {t(ACTION_LABEL[a])}
            </Button>
          ))
        )}
      </div>
    </section>
  );
}
