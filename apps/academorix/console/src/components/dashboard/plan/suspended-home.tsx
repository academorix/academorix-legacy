import { useAcademySuspension, useMyRegistersToday } from "@academorix/api/react";
import {
  Bell,
  Calendar,
  Check,
  CircleInfo,
  Comment,
  CreditCard,
  FileCheck,
  FileText,
  Flag,
  ListUl,
  Lock,
  Persons,
  Shield,
  ShieldCheck,
  Sliders,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useState, type ComponentType, type SVGProps } from "react";
import { Link, useNavigate } from "react-router";

import { useI18n, useT } from "@/components/i18n/i18n";
import { useCanOpen } from "@/functions/access.function";

import { RaiseConcernDrawer } from "../safety/raise-concern-drawer";
import { useShowRaiseConcern } from "../safety/use-raise-concern";
import { contactSupport } from "./suspended-actions";
import { PAUSED_AREAS, registersToTake, SAFETY_TILES, type SafetyTileId } from "./suspended-model";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

const TILE_ICON: Record<SafetyTileId, Icon> = {
  registers: FileCheck,
  checkIn: Check,
  visitors: ListUl,
  concern: Flag,
  incidents: FileText,
  medical: Shield,
  emergency: Bell,
  safeguarding: Lock,
};

const PAUSED_ICON: Record<(typeof PAUSED_AREAS)[number], Icon> = {
  money: CreditCard,
  messages: Comment,
  schedule: Calendar,
  people: Persons,
  settings: Sliders,
};

const TILE =
  "flex min-h-24 flex-col gap-2 rounded-surface border border-separator bg-surface p-4 text-start outline-none hover:bg-surface-secondary focus-visible:ring-2 focus-visible:ring-focus";

/*
 * The suspended academy's home (`/`, board SafetyAlwaysSuspended, ACA-3186): what stays open for
 * child safety (eight tiles, each shown only to people whose role opens it; the server still
 * decides every call), what is paused (nothing is deleted), and why and who can help. The
 * registers count and the billing facts are the server's answers.
 */
export function SuspendedHome({ academy }: { academy: string }) {
  const t = useT();
  const navigate = useNavigate();
  const canOpen = useCanOpen();
  const showConcern = useShowRaiseConcern();
  const [concernOpen, setConcernOpen] = useState(false);
  const mayTakeRegisters = canOpen("/attendance/registers");
  const today = useMyRegistersToday(mayTakeRegisters);
  const toTake = registersToTake(today.data);
  const tiles = SAFETY_TILES.filter((tile) =>
    tile.path === null ? showConcern : canOpen(tile.path),
  );
  return (
    <div className="space-y-6" data-testid="suspended-home">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl space-y-1">
          <h1 className="type-h1">{t("console.care.suspended.home.title")}</h1>
          <p className="type-body text-muted">
            {t("console.care.suspended.home.body", { academy })}
          </p>
        </div>
        {mayTakeRegisters ? (
          <Button variant="primary" onPress={() => void navigate("/attendance/registers")}>
            <FileCheck aria-hidden className="size-4" />
            {t("console.care.suspended.action.takeRegisters")}
          </Button>
        ) : null}
      </div>

      <section aria-labelledby="suspended-open-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="type-label uppercase text-muted" id="suspended-open-title">
            {t("console.care.suspended.home.openTitle")}
          </h2>
          <p className="type-caption flex items-center gap-1 text-muted">
            <ShieldCheck aria-hidden className="size-3.5" />
            {t("console.care.suspended.home.neverLocked")}
          </p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map((tile) => {
            const I = TILE_ICON[tile.id];
            const body = (
              <>
                <I aria-hidden className="size-5 text-accent" />
                <span className="type-label flex items-center gap-2">
                  {t(`console.care.suspended.tile.${tile.id}.title`)}
                  {tile.id === "registers" && toTake > 0 ? (
                    <Chip color="accent" size="sm" variant="soft">
                      <Chip.Label>{toTake}</Chip.Label>
                    </Chip>
                  ) : null}
                </span>
                <span className="type-small text-muted">
                  {tile.id === "registers"
                    ? t("console.care.suspended.tile.registers.count", { count: toTake })
                    : t(`console.care.suspended.tile.${tile.id}.body`)}
                </span>
              </>
            );
            return (
              <li key={tile.id}>
                {tile.path === null ? (
                  <button
                    className={`${TILE} w-full`}
                    type="button"
                    onClick={() => setConcernOpen(true)}
                  >
                    {body}
                  </button>
                ) : (
                  <Link className={TILE} to={tile.path}>
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <PausedList />
        <WhyCard />
      </div>
      {showConcern ? (
        <RaiseConcernDrawer isOpen={concernOpen} onOpenChange={setConcernOpen} />
      ) : null}
    </div>
  );
}

/** "Paused while suspended": what stops, with a Paused chip (lock + word) on each; nothing is deleted. */
function PausedList() {
  const t = useT();
  return (
    <section
      aria-labelledby="suspended-paused-title"
      className="divide-y divide-separator rounded-surface border border-separator bg-surface"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <h2 className="type-h4" id="suspended-paused-title">
          {t("console.care.suspended.paused.title")}
        </h2>
        <span className="type-small text-muted">
          {t("console.care.suspended.paused.nothingDeleted")}
        </span>
      </div>
      <ul className="divide-y divide-separator">
        {PAUSED_AREAS.map((area) => {
          const I = PAUSED_ICON[area];
          return (
            <li key={area} className="flex items-center gap-3 px-4 py-3">
              <I aria-hidden className="size-4 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="type-label">{t(`console.care.suspended.paused.${area}.title`)}</p>
                <p className="type-small text-muted">
                  {t(`console.care.suspended.paused.${area}.body`)}
                </p>
              </div>
              <Chip size="sm" variant="soft">
                <Lock aria-hidden className="size-3" />
                <Chip.Label>{t("console.care.suspended.paused.chip")}</Chip.Label>
              </Chip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** "Why and who can help": the server's answer; the billing facts reach billing managers only. */
function WhyCard() {
  const t = useT();
  const { formatLocale } = useI18n();
  const why = useAcademySuspension(true);
  const cause = why.data?.cause ?? null;
  const since = why.data?.unpaidSince ?? null;
  return (
    <section
      aria-labelledby="suspended-why-title"
      className="space-y-3 rounded-surface border border-separator bg-surface p-4"
    >
      <h2 className="type-h4 flex items-center gap-2" id="suspended-why-title">
        <CircleInfo aria-hidden className="size-4" />
        {t("console.care.suspended.why.title")}
      </h2>
      {cause ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 type-small">
          <dt className="text-muted">{t("console.care.suspended.why.by")}</dt>
          <dd>
            {cause === "operator"
              ? t("console.care.suspended.why.byOperator")
              : t("console.care.suspended.why.byRenewal")}
          </dd>
          {since ? (
            <>
              <dt className="text-muted">{t("console.care.suspended.why.unpaidSince")}</dt>
              <dd>
                {new Intl.DateTimeFormat(formatLocale, { dateStyle: "long" }).format(
                  new Date(since),
                )}
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      <p className="type-small text-muted">{t("console.care.suspended.why.body")}</p>
      <Button size="sm" variant="secondary" onPress={contactSupport}>
        <Comment aria-hidden className="size-4" />
        {t("console.care.suspended.action.contactSupport")}
      </Button>
    </section>
  );
}
