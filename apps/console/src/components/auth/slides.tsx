import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Check, Clock, CreditCard, Persons, ShieldCheck, Xmark } from "@gravity-ui/icons";
import { Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

/*
 * The Slide Registry (spec 044, Requirement 3): what the brand panel's carousel and the narrow
 * Tip Line show, per context. A UI Snippet is a small, non-interactive rendering of a real console
 * pattern built from the component library with sample props — never a screenshot, never real
 * data — and it is outside the accessibility tree (`aria-hidden` + `inert`, 3.8); the slide's
 * title and copy carry the meaning.
 */

export type AuthContextKind = "signin" | "signup";

export interface Slide {
  /** Stable id: the analytics `slide_id`. */
  id: string;
  title: AcademorixMessageKey;
  body: AcademorixMessageKey;
  Visual: () => ReactNode;
}

export const SLIDES: Record<AuthContextKind, readonly Slide[]> = {
  signin: [
    {
      id: "coach",
      title: "auth.slide.coach.title",
      body: "auth.slide.coach.body",
      Visual: RegisterSnippet,
    },
    {
      id: "family",
      title: "auth.slide.family.title",
      body: "auth.slide.family.body",
      Visual: FamilySnippet,
    },
    {
      id: "front_desk",
      title: "auth.slide.frontDesk.title",
      body: "auth.slide.frontDesk.body",
      Visual: PickupSnippet,
    },
    {
      id: "owner",
      title: "auth.slide.owner.title",
      body: "auth.slide.owner.body",
      Visual: OwnerSnippet,
    },
  ],
  signup: [
    {
      id: "trial",
      title: "auth.slide.trial.title",
      body: "auth.slide.trial.body",
      Visual: TrialOffer,
    },
    {
      id: "founding",
      title: "auth.slide.founding.title",
      body: "auth.slide.founding.body",
      Visual: FoundingOffer,
    },
  ],
};

/** The frame every snippet sits in: decorative, unfocusable, outside the a11y tree. */
function Snippet({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      aria-hidden
      className={clsx("pointer-events-none w-full max-w-sm select-none", className)}
      // `inert` keeps every descendant out of the tab order and the accessibility tree.
      inert
    >
      {children}
    </div>
  );
}

function RegisterSnippet() {
  const { t } = useI18n();
  const rows: { name: string; state: "present" | "late" | "absent" }[] = [
    { name: "Omar S.", state: "present" },
    { name: "Lina K.", state: "present" },
    { name: "Yousef A.", state: "late" },
    { name: "Maya R.", state: "absent" },
  ];
  return (
    <Snippet>
      <Card className="space-y-3 p-4 shadow-lg">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">{t("auth.snippet.register.title")}</span>
          <Chip size="sm" variant="soft" color="success">
            <Chip.Label>{t("auth.snippet.register.count", { done: 3, total: 4 })}</Chip.Label>
          </Chip>
        </div>
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.name} className="flex items-center justify-between text-sm">
              <span>{r.name}</span>
              <Chip
                size="sm"
                variant="soft"
                color={
                  r.state === "present" ? "success" : r.state === "late" ? "warning" : "danger"
                }
              >
                {r.state === "present" ? (
                  <Check className="size-3" />
                ) : r.state === "late" ? (
                  <Clock className="size-3" />
                ) : (
                  <Xmark className="size-3" />
                )}
                <Chip.Label>{t(`auth.snippet.register.${r.state}`)}</Chip.Label>
              </Chip>
            </li>
          ))}
        </ul>
      </Card>
    </Snippet>
  );
}

function FamilySnippet() {
  const { t } = useI18n();
  return (
    <Snippet className="space-y-3">
      <Card className="flex-row items-center gap-3 p-4 shadow-lg">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-soft-foreground">
          <Clock className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{t("auth.snippet.family.match")}</p>
          <p className="text-xs text-muted">{t("auth.snippet.family.where")}</p>
        </div>
        <Chip size="sm" variant="soft" color="success">
          <Chip.Label>{t("auth.snippet.family.going")}</Chip.Label>
        </Chip>
      </Card>
      <Card className="flex-row items-center gap-3 p-4 shadow-lg">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-warning-soft text-warning-soft-foreground">
          <CreditCard className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{t("auth.snippet.family.fee")}</p>
          <p className="text-xs text-muted">{t("auth.snippet.family.due")}</p>
        </div>
      </Card>
    </Snippet>
  );
}

function PickupSnippet() {
  const { t } = useI18n();
  return (
    <Snippet>
      <Card className="space-y-3 p-4 shadow-lg">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="size-4 text-success" />
          {t("auth.snippet.pickup.title")}
        </div>
        <p className="font-mono text-3xl font-semibold tracking-[0.3em]" dir="ltr">
          482 913
        </p>
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted">{t("auth.snippet.pickup.by")}</span>
          <Chip size="sm" variant="soft" color="success">
            <Check className="size-3" />
            <Chip.Label>{t("auth.snippet.pickup.verified")}</Chip.Label>
          </Chip>
        </div>
      </Card>
    </Snippet>
  );
}

function OwnerSnippet() {
  const { t } = useI18n();
  const tiles: { label: AcademorixMessageKey; value: string; delta: string }[] = [
    { label: "auth.snippet.owner.collected", value: "AED 48,200", delta: "+12%" },
    { label: "auth.snippet.owner.attendance", value: "91%", delta: "+3 pts" },
    { label: "auth.snippet.owner.athletes", value: "214", delta: "+18" },
  ];
  return (
    <Snippet>
      <div className="grid grid-cols-3 gap-2">
        {tiles.map((x) => (
          <Card key={x.label} className="gap-1 p-3 shadow-lg">
            <span className="text-[11px] leading-tight text-muted">{t(x.label)}</span>
            <span className="text-base font-semibold tabular-nums" dir="ltr">
              {x.value}
            </span>
            <span className="text-[11px] font-semibold text-success tabular-nums" dir="ltr">
              {x.delta}
            </span>
          </Card>
        ))}
      </div>
    </Snippet>
  );
}

function TrialOffer() {
  const { t } = useI18n();
  return (
    <Snippet>
      <Card className="space-y-2 p-5 shadow-lg">
        <Chip size="sm" variant="soft" color="accent">
          <Chip.Label>{t("auth.offer.trial.badge")}</Chip.Label>
        </Chip>
        <p className="type-title text-[32px] leading-none italic">
          {t("auth.offer.trial.headline")}
        </p>
        <ul className="space-y-1 text-sm">
          {(
            [
              "auth.offer.trial.point1",
              "auth.offer.trial.point2",
              "auth.offer.trial.point3",
            ] as const
          ).map((k) => (
            <li key={k} className="flex items-start gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-success" />
              {t(k)}
            </li>
          ))}
        </ul>
      </Card>
    </Snippet>
  );
}

function FoundingOffer() {
  const { t } = useI18n();
  return (
    <Snippet>
      <Card className="space-y-2 p-5 shadow-lg">
        <Chip size="sm" variant="soft" color="warning">
          <Persons className="size-3" />
          <Chip.Label>{t("auth.offer.founding.badge")}</Chip.Label>
        </Chip>
        <p className="type-title text-[32px] leading-none italic">
          {t("auth.offer.founding.headline")}
        </p>
        <p className="text-sm text-muted">{t("auth.offer.founding.detail")}</p>
      </Card>
    </Snippet>
  );
}
