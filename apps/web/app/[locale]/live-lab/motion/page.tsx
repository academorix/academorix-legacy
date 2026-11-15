/**
 * SCRATCH PAGE, deleted before release with the rest of /live-lab: every motion primitive
 * (components/land/kit/motion) and the sideways rows (kit/rail) as a page uses them, on a light and
 * a dark band. Words live in ./copy. Not linked from anywhere and never indexed.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import {
  Fan,
  LiveMoment,
  Mark,
  MotionRuntime,
  PRESS,
  Rise,
  RiseBar,
  Roll,
  Runner,
  Stagger,
  Wipe,
  Land,
} from "@/components/land/kit/motion";
import { Photo } from "@/components/land/kit/photo";
import { Rail } from "@/components/land/kit/rail";
import { isLocale } from "@/lib/i18n/locale";

import { COPY } from "./copy";

export const metadata: Metadata = {
  title: "Motion lab",
  robots: { index: false, follow: false },
};

const card =
  "flex min-h-[132px] w-[260px] flex-col gap-2 rounded-[16px] border border-border bg-surface p-5 text-foreground";

function Block({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h3 className="ld-label">{name}</h3>
      {children}
    </section>
  );
}

function cards(items: readonly (readonly [string, string])[]) {
  return items.map(([t, b]) => (
    <div className={`${card} ${PRESS}`} key={t}>
      <p className="font-heading text-[18px] font-bold leading-tight">{t}</p>
      <p className="text-[14px] leading-snug text-muted">{b}</p>
    </div>
  ));
}

function Everything({ locale }: { locale: "en" | "ar" | "ru" | string }) {
  const c = COPY;
  return (
    <div className="flex flex-col gap-12">
      <Block name={c.wipe.name}>
        <Wipe bg="var(--surface)" className="rounded-[16px] border border-border bg-surface p-6">
          <p className="font-heading text-[24px] font-bold">{c.wipe.group}</p>
          <p className="text-[16px] text-muted">{c.wipe.when}</p>
          <p className="text-[16px] text-muted">{c.wipe.coach}</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {c.wipe.chips.map((chip) => (
              <li className="rounded-full border border-border px-3 py-1 text-[14px]" key={chip}>
                {chip}
              </li>
            ))}
          </ul>
        </Wipe>
      </Block>

      <Block name={c.mark.name}>
        <h2 className="font-heading text-[40px] font-extrabold leading-[1.05]">
          <Land>{c.mark.lineA}</Land>
          <Land delay={60}>
            {c.mark.lineB.replace(c.mark.markB, "")}
            <Mark>{c.mark.markB}</Mark>
          </Land>
        </h2>
        <h2 className="font-heading text-[32px] font-bold leading-[1.1]" data-motion="mark">
          {c.mark.title.replace(c.mark.titleMark, "")}
          <span className="ld-hl">{c.mark.titleMark}</span>
        </h2>
      </Block>

      <Block name={c.roll.name}>
        <div className="flex flex-wrap gap-8 font-heading text-[48px] font-extrabold leading-none">
          <div>
            <p className="text-[14px] font-normal text-muted">{c.roll.price}</p>
            <Roll value="AED 249.00" />
          </div>
          <div>
            <p className="text-[14px] font-normal text-muted">{c.roll.time}</p>
            <Roll value={c.roll.timeValue} />
          </div>
          <div>
            <p className="text-[14px] font-normal text-muted">{c.roll.count}</p>
            <Roll from={c.roll.countFrom} value={c.roll.countValue} />
          </div>
        </div>
      </Block>

      <Block name={c.rise.name}>
        <div className="grid gap-8 md:grid-cols-2">
          <Rise
            className="flex h-[160px] items-end gap-6 border-b border-border px-2"
            label={c.rise.label}
          >
            {c.rise.bars.map(([a, b], i) => (
              <div className="flex h-full flex-1 items-end gap-1" key={c.rise.months[i]}>
                <RiseBar className="flex-1" i={i} value={a} />
                <RiseBar chase className="flex-1" i={i} value={b} />
              </div>
            ))}
          </Rise>
          <div className="flex flex-col gap-2">
            <p className="text-[14px] text-muted">
              {c.rise.budget}, {c.rise.budgetValue}%
            </p>
            <Rise className="h-3 rounded-full bg-surface-secondary">
              <RiseBar className="h-full rounded-full" i={0} row value={c.rise.budgetValue} />
            </Rise>
          </div>
        </div>
      </Block>

      <Block name={c.runner.name}>
        <div className="max-w-[640px] rounded-[16px] border border-border bg-surface p-5">
          <p className="font-heading text-[18px] font-bold">{c.runner.title}</p>
          <p className="mb-3 text-[14px] text-muted">{c.runner.sub}</p>
          <Runner hi={97} label={c.runner.label} lo={90} values={c.runner.values} />
        </div>
      </Block>

      <Block name={c.live.name}>
        <div className="grid gap-6 md:grid-cols-2">
          <LiveMoment
            className="flex flex-col gap-3 rounded-[16px] border border-border bg-surface p-5"
            label={c.live.a.label}
          >
            <p className="font-heading text-[16px] font-bold">{c.live.a.head}</p>
            <p className="text-[14px] text-muted">{c.live.a.marked}</p>
            <div className="flex items-center justify-between gap-3 text-[14px]">
              <span>{c.live.a.rows[0].name}</span>
              <span data-live-fx="flip">
                <span data-face="a">{c.live.a.rows[0].from}</span>
                <span data-face="b" className="font-bold">
                  {c.live.a.rows[0].to}
                </span>
              </span>
            </div>
            <div
              className="flex items-center justify-between gap-3 rounded-[10px] bg-surface-secondary px-3 py-2 text-[14px]"
              data-live-fx="arrive"
              style={{ "--at": "600ms" } as React.CSSProperties}
            >
              <span>{c.live.a.rows[1].name}</span>
              <span className="text-muted">{c.live.a.rows[1].chip}</span>
            </div>
            <div className="flex items-center justify-between gap-3 text-[14px]">
              <span>{c.live.a.rows[2].name}</span>
              <span className="text-muted">{c.live.a.rows[2].note}</span>
            </div>
          </LiveMoment>
          <LiveMoment
            className="flex flex-col gap-3 rounded-[16px] border border-border bg-surface p-5"
            duration={6000}
            label={c.live.b.label}
          >
            <p className="font-heading text-[16px] font-bold">{c.live.b.head}</p>
            <div className="flex items-center gap-3">
              <span
                className="rounded-full bg-surface-secondary px-4 py-2 text-[14px] font-semibold"
                data-live-fx="press"
              >
                <span data-live-fx="pulse">{c.live.b.going}</span>
              </span>
              <span className="font-heading text-[28px] font-extrabold">
                <span data-live-fx="flip">
                  <span data-face="a">10 / 14</span>
                  <span data-face="b">11 / 14</span>
                </span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-surface-secondary">
              <div
                className="h-full w-full rounded-full bg-foreground"
                data-live-fx="fill"
                style={{ "--v0": 0.71, "--v1": 0.79 } as React.CSSProperties}
              />
            </div>
            <p className="text-[14px] text-muted">
              {c.live.b.onDuty}: {c.live.b.coach}
            </p>
          </LiveMoment>
        </div>
      </Block>

      <Block name={c.stagger.name}>
        <Stagger className="flex flex-wrap gap-4">{cards(c.stagger.cards)}</Stagger>
      </Block>

      <Block name={c.press.name}>
        <div className="flex flex-wrap items-center gap-4">
          <button
            className={`${PRESS} rounded-full bg-accent px-6 py-3 font-semibold text-accent-foreground`}
            type="button"
          >
            {c.press.primary}
          </button>
          <button
            className={`${PRESS} rounded-full border border-border bg-surface px-6 py-3 font-semibold`}
            type="button"
          >
            {c.press.secondary}
          </button>
          <div className={`${card} min-h-0`}>
            <p className="font-semibold">{c.press.card}</p>
            <p className="text-[14px] text-muted">{c.press.cardNote}</p>
          </div>
        </div>
      </Block>

      <Block name={c.fan.name}>
        <Fan className="flex flex-wrap gap-4">
          {c.fan.cards.map(([t, b]) => (
            <div className={`${card} min-h-[96px] w-[168px]`} key={t}>
              <p className="font-heading text-[18px] font-bold">{t}</p>
              <p className="text-[14px] text-muted">{b}</p>
            </div>
          ))}
        </Fan>
      </Block>

      <Block name={c.rail.name}>
        <Rail labels={c.rail.labels} motion="stagger">
          {cards(c.rail.cards)}
        </Rail>
      </Block>

      <Block name={c.pictures.name}>
        <Rail kind="picture" labels={c.pictures.labels}>
          {c.pictures.photos.map(([id, name]) => (
            <div className="w-[240px]" key={id}>
              <Photo
                alt={name}
                className="rounded-[16px]"
                id={id}
                locale={locale as "en"}
                ratio="4 / 5"
                sizes="240px"
              />
              <p className="mt-2 font-semibold">{name}</p>
            </div>
          ))}
        </Rail>
      </Block>
    </div>
  );
}

export default async function MotionLabPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-16 px-4 py-12 md:px-8">
      <MotionRuntime />
      <header className="flex flex-col gap-3">
        <h1 className="type-h1">{COPY.title}</h1>
        <p className="max-w-[60ch] text-[18px] text-muted">{COPY.lede}</p>
      </header>
      <div className="rounded-[24px] bg-background p-4 md:p-8">
        <Everything locale={locale} />
      </div>
      <div className="dark rounded-[24px] bg-background p-4 text-foreground md:p-8">
        <h2 className="mb-8 font-heading text-[24px] font-bold">{COPY.dark}</h2>
        <Everything locale={locale} />
      </div>
    </main>
  );
}
