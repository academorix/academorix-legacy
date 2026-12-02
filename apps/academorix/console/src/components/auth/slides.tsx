import { useSignInSlides as useServedSignInSlides } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { PersonAvatar } from "@academorix/ui/web";
import { Check, Clock, CreditCard, Persons, ShieldCheck, Xmark } from "@gravity-ui/icons";
import { Card, Chip } from "@heroui/react";
import { clsx } from "clsx";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useI18n } from "@/components/i18n/i18n";
import {
  isKnownScene,
  readSignInSlides,
  type SignInContext,
  type SignInScene,
} from "@/functions/sign-in-slides.function";

/*
 * The Slide Registry (spec 044, Requirement 3): what the brand panel's carousel and the narrow
 * Tip Line show, per context. A UI Snippet is a non-interactive rendering of a real console
 * pattern built from the component library with sample props — never a screenshot, never real
 * data — and it is outside the accessibility tree (`aria-hidden` + `inert`, 3.8); the slide's
 * title and copy carry the meaning.
 *
 * Each snippet is a small composed scene for the brand panel: one main card at full size and,
 * where it helps, a second card overlapping its corner. They play a short "it just happened"
 * beat on entry (a register ticking, a fee going Paid, a code verifying); under reduced motion
 * they render the end state straight away.
 */

export type AuthContextKind = SignInContext;

export interface Slide {
  /** Stable id: the analytics `slide_id`. */
  id: string;
  /** Already worded in the person's language (`lib/sign-in-slides.ts`). */
  title: string;
  body: string;
  Visual: () => ReactNode;
}

/** The scenes the panel can draw; `lib/sign-in-slides.ts` decides which of them show. */
const SCENES: Record<SignInScene, () => ReactNode> = {
  coach: RegisterSnippet,
  family: FamilySnippet,
  front_desk: PickupSnippet,
  owner: OwnerSnippet,
  trial: TrialOffer,
  founding: FoundingOffer,
};

/**
 * The slides of a context in the current language, through the one reader: the Studio's slides
 * served by `GET /public/console-content` (ACA-757; asked for the sign-in panel only, the one that
 * shows them) and the built-in content whenever the read fails, is pending or comes back empty.
 */
export function useSignInSlides(context: AuthContextKind): readonly Slide[] {
  const { t, locale } = useI18n();
  const served = useServedSignInSlides({ context, locale }, { enabled: context === "signin" }).data;
  return useMemo(
    () =>
      readSignInSlides(
        context,
        (key) => t.dynamic(key, key),
        new Date().toISOString(),
        served,
      ).slides.flatMap((s) => (isKnownScene(s.scene) ? [{ ...s, Visual: SCENES[s.scene] }] : [])),
    // `t` changes with the language; the reader is pure.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [context, locale, served],
  );
}

/** Counts 0 → `to`, one step per `everyMs` after `delayMs`; jumps to `to` under reduced motion. */
function useBeat(to: number, everyMs: number, delayMs = 450): number {
  const reduced = useReducedMotion() ?? false;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (reduced || n >= to) return;
    const id = window.setTimeout(() => setN((x) => x + 1), n === 0 ? delayMs : everyMs);
    return () => window.clearTimeout(id);
  }, [n, to, everyMs, delayMs, reduced]);
  return reduced ? to : n;
}

/** The frame every snippet sits in: decorative, unfocusable, outside the a11y tree. */
function Snippet({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useI18n();
  return (
    <div
      aria-hidden
      className={clsx("pointer-events-none relative w-full select-none", className)}
      // `inert` keeps every descendant out of the tab order and the accessibility tree.
      inert
    >
      {/* Sample content is never presented as real (S.31). */}
      <Chip className="mb-3" size="sm" variant="tertiary">
        <Chip.Label>{t("auth.snippet.example")}</Chip.Label>
      </Chip>
      {children}
    </div>
  );
}

/** A card that floats over the main one's corner (logical: the end side in either direction). */
function Floating({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      className={clsx("absolute z-10", className)}
      initial={reduced ? false : { opacity: 0, y: 12 }}
      transition={{ delay: reduced ? 0 : 0.9, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}

const STAGE_CARD = "rounded-2xl border border-separator/60 shadow-2xl shadow-black/25";

/**
 * A person on a slide: their cast character (CTO, 27 Nov: a person never gets initials). The cast
 * here is fictional, so each has a fixed demo id; never a seed from the name.
 */
function Face({
  name,
  demoId,
  kind = "athlete",
}: {
  name: string;
  demoId: string;
  kind?: "athlete" | "guardian";
}) {
  return <PersonAvatar decorative kind={kind} name={name} publicId={demoId} size={36} />;
}

function RegisterSnippet() {
  const { t } = useI18n();
  const rows: { name: string; state: "present" | "late" | "absent"; demoId: string }[] = [
    { name: "Omar S.", state: "present", demoId: "ath_demo_slide_1" },
    { name: "Lina K.", state: "present", demoId: "ath_demo_slide_2" },
    { name: "Yousef A.", state: "late", demoId: "ath_demo_slide_3" },
    { name: "Maya R.", state: "absent", demoId: "ath_demo_slide_4" },
  ];
  const reduced = useReducedMotion() ?? false;
  const marked = useBeat(rows.length, 520);
  const present = rows.slice(0, marked).filter((r) => r.state !== "absent").length;
  return (
    <Snippet className="max-w-[35rem] pe-14 pb-12">
      <Card className={clsx(STAGE_CARD, "gap-0 p-0")}>
        <div className="flex items-center justify-between gap-3 border-b border-separator px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-accent text-accent-foreground">
              <Check className="size-5" />
            </span>
            <span className="type-body font-semibold">{t("auth.snippet.register.title")}</span>
          </div>
          <Chip color="success" size="md" variant="soft">
            <Chip.Label className="tabular-nums">
              {t("auth.snippet.register.count", { done: marked, total: rows.length })}
            </Chip.Label>
          </Chip>
        </div>
        <ul className="divide-y divide-separator">
          {rows.map((r, i) => {
            const on = i < marked;
            return (
              <li key={r.name} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <span className="flex min-w-0 items-center gap-3">
                  <Face demoId={r.demoId} name={r.name} />
                  <span className="truncate text-[15px] font-medium" dir="ltr">
                    {r.name}
                  </span>
                </span>
                {on ? (
                  <motion.span
                    animate={{ opacity: 1, scale: 1 }}
                    initial={reduced ? false : { opacity: 0, scale: 0.85 }}
                    transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <Chip
                      color={
                        r.state === "present"
                          ? "success"
                          : r.state === "late"
                            ? "warning"
                            : "danger"
                      }
                      size="md"
                      variant="soft"
                    >
                      {r.state === "present" ? (
                        <Check className="size-3.5" />
                      ) : r.state === "late" ? (
                        <Clock className="size-3.5" />
                      ) : (
                        <Xmark className="size-3.5" />
                      )}
                      <Chip.Label>{t(`auth.snippet.register.${r.state}`)}</Chip.Label>
                    </Chip>
                  </motion.span>
                ) : (
                  <span className="h-7 w-20 rounded-full bg-surface-secondary" />
                )}
              </li>
            );
          })}
        </ul>
        <div className="px-5 py-4">
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{ width: `${(marked / rows.length) * 100}%` }}
            />
          </div>
        </div>
      </Card>
      <Floating className="end-0 bottom-0">
        <Card className={clsx(STAGE_CARD, "flex-row items-center gap-3 px-4 py-3")}>
          <span className="grid size-9 place-items-center rounded-full bg-success-soft text-success-soft-foreground">
            <Persons className="size-4" />
          </span>
          <span className="type-h2 font-bold tabular-nums" dir="ltr">
            {present}/{rows.length}
          </span>
        </Card>
      </Floating>
    </Snippet>
  );
}

function FamilySnippet() {
  const { t } = useI18n();
  const reduced = useReducedMotion() ?? false;
  const paid = useBeat(1, 0, 1500) === 1;
  return (
    <Snippet className="max-w-[32rem] space-y-4">
      <Card className={clsx(STAGE_CARD, "flex-row items-center gap-4 p-5")}>
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-soft-foreground">
          <Clock className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="type-body font-semibold">{t("auth.snippet.family.match")}</p>
          <p className="type-small text-muted">{t("auth.snippet.family.where")}</p>
        </div>
        <Chip color="success" size="md" variant="soft">
          <Check className="size-3.5" />
          <Chip.Label>{t("auth.snippet.family.going")}</Chip.Label>
        </Chip>
      </Card>
      <Card className={clsx(STAGE_CARD, "gap-4 p-5")}>
        <div className="flex items-center gap-4">
          <span
            className={clsx(
              "grid size-12 shrink-0 place-items-center rounded-xl transition-colors duration-500",
              paid
                ? "bg-success-soft text-success-soft-foreground"
                : "bg-warning-soft text-warning-soft-foreground",
            )}
          >
            {paid ? <Check className="size-6" /> : <CreditCard className="size-6" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="type-body font-semibold">{t("auth.snippet.family.fee")}</p>
            <p className="type-small text-muted">
              {paid ? t("auth.snippet.family.receipt") : t("auth.snippet.family.due")}
            </p>
          </div>
          <motion.span
            key={paid ? "paid" : "due"}
            animate={{ scale: 1 }}
            initial={reduced ? false : { scale: 0.8 }}
          >
            <Chip color={paid ? "success" : "warning"} size="md" variant="soft">
              <Chip.Label>
                {paid ? t("auth.snippet.family.paid") : t("auth.snippet.family.dueChip")}
              </Chip.Label>
            </Chip>
          </motion.span>
        </div>
      </Card>
    </Snippet>
  );
}

function PickupSnippet() {
  const { t } = useI18n();
  const digits = "482913";
  const shown = useBeat(digits.length, 110, 300);
  const verified = shown === digits.length;
  return (
    <Snippet className="max-w-[32rem]">
      <Card className={clsx(STAGE_CARD, "gap-5 p-6")}>
        <div className="flex items-center gap-2.5 type-body font-semibold">
          <ShieldCheck className="size-5 text-success" />
          {t("auth.snippet.pickup.title")}
        </div>
        <div className="flex gap-2" dir="ltr">
          {digits.split("").map((d, i) => (
            <span
              key={i}
              className={clsx(
                "grid h-16 flex-1 place-items-center rounded-xl border font-mono type-h1 font-semibold transition-colors",
                i < shown
                  ? "border-accent/60 bg-accent-soft text-foreground"
                  : "border-separator bg-surface-secondary text-transparent",
                i === 2 && "me-2",
              )}
            >
              {d}
            </span>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-separator pt-4">
          <span className="flex items-center gap-3 type-small text-muted">
            <Face
              demoId="usr_demo_slide_pickup"
              kind="guardian"
              name={t("auth.snippet.pickup.by")}
            />
            {t("auth.snippet.pickup.by")}
          </span>
          <Chip color={verified ? "success" : "default"} size="md" variant="soft">
            {verified ? <Check className="size-3.5" /> : null}
            <Chip.Label>{verified ? t("auth.snippet.pickup.verified") : "…"}</Chip.Label>
          </Chip>
        </div>
      </Card>
    </Snippet>
  );
}

function OwnerSnippet() {
  const { t } = useI18n();
  const reduced = useReducedMotion() ?? false;
  // Shape only, no figures: the tiles name what an owner sees, the bars are an illustration.
  const tiles: AcademorixMessageKey[] = [
    "auth.snippet.owner.collected",
    "auth.snippet.owner.attendance",
    "auth.snippet.owner.athletes",
  ];
  const bars = [38, 52, 47, 61, 70, 84];
  return (
    <Snippet className="max-w-[34rem] space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {tiles.map((label) => (
          <Card key={label} className={clsx(STAGE_CARD, "gap-2 p-4")}>
            <span className="type-caption leading-tight text-muted">{t(label)}</span>
            <span className="block h-6 w-3/4 rounded-md bg-surface-secondary" />
            <span className="block h-3 w-1/2 rounded-md bg-success-soft" />
          </Card>
        ))}
      </div>
      <Card className={clsx(STAGE_CARD, "gap-4 p-5")}>
        <span className="type-small font-semibold">{t("auth.snippet.owner.trend")}</span>
        <div className="flex h-32 items-end gap-3">
          {bars.map((h, i) => (
            <motion.span
              key={i}
              animate={{ scaleY: 1 }}
              className={clsx(
                "block flex-1 origin-bottom rounded-t-lg",
                i === bars.length - 1 ? "bg-accent" : "bg-accent/30",
              )}
              initial={reduced ? false : { scaleY: 0 }}
              style={{ height: `${h}%` }}
              transition={{ delay: 0.25 + i * 0.07, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            />
          ))}
        </div>
      </Card>
    </Snippet>
  );
}

function TrialOffer() {
  const { t } = useI18n();
  const points = [
    "auth.offer.trial.point1",
    "auth.offer.trial.point2",
    "auth.offer.trial.point3",
  ] as const;
  const shown = useBeat(points.length, 260, 350);
  return (
    <Snippet className="max-w-[32rem]">
      <Card className={clsx(STAGE_CARD, "gap-5 p-7")}>
        <Chip className="self-start" color="accent" size="md" variant="soft">
          <Chip.Label>{t("auth.offer.trial.badge")}</Chip.Label>
        </Chip>
        <p className="auth-hero text-[3.75rem]">{t("auth.offer.trial.headline")}</p>
        <ul className="space-y-3 type-body">
          {points.map((k, i) => (
            <li
              key={k}
              className={clsx(
                "flex items-start gap-3 transition-opacity duration-300",
                i < shown ? "opacity-100" : "opacity-0",
              )}
            >
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success-soft text-success-soft-foreground">
                <Check className="size-3.5" />
              </span>
              {t(k)}
            </li>
          ))}
        </ul>
      </Card>
    </Snippet>
  );
}

/** The Founding Academy offer: the strongest card on the panel (volt, large price). */
function FoundingOffer() {
  const { t } = useI18n();
  return (
    <Snippet className="max-w-[34rem]">
      <div
        className="relative overflow-hidden rounded-3xl bg-volt p-8 text-ink shadow-2xl shadow-black/30"
        data-theme="light"
      >
        <div
          aria-hidden
          className="brand-pattern-slash-field brand-pattern-on-volt absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_70%)]"
        />
        <div className="relative space-y-6">
          <span className="inline-flex items-center gap-2 rounded-full bg-ink px-3 py-1.5 type-small font-semibold text-volt">
            <Persons className="size-4" />
            {t("auth.offer.founding.badge")}
          </span>
          <p className="auth-hero text-[4.5rem]">{t("auth.offer.founding.headline")}</p>
          <p className="max-w-sm type-body-lg leading-snug font-medium">
            {t("auth.offer.founding.detail")}
          </p>
          <ul className="grid gap-2.5 border-t border-ink/15 pt-5 type-body font-semibold">
            {(
              [
                "auth.offer.founding.point1",
                "auth.offer.founding.point2",
                "auth.offer.founding.point3",
              ] as const
            ).map((k) => (
              <li key={k} className="flex items-center gap-3">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-volt">
                  <Check className="size-3.5" />
                </span>
                {t(k)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Snippet>
  );
}
