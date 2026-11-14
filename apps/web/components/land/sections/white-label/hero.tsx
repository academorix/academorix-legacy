import { Palette, Pause, Play } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { WlHeroSection, WlSurface } from "@/lib/marketing/content";

import { Eyebrow, More, Slab, Status, Title } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { BrowserFrame, PhoneFrame } from "../../kit/frames";
import type { SectionProps } from "../types";
import { MiniApp, MiniEmail, MiniInvoice, MiniSite } from "./mock";

/**
 * `wlHero` — the page's one h1, a way to try a colour and the state of each part, then the brand
 * switch: the website, the app, an email and an invoice turn from the standard look into the
 * academy's own, one after another (a CSS loop in styles/land/white-label.css). The loop runs over
 * five seconds, so it has a pause (a checkbox: no script); with reduced motion it rests on the
 * academy's own brand.
 */
export function WlHero({ section, site }: SectionProps<WlHeroSection>) {
  const id = section.anchor ?? section._key;
  const { mock, steps, pause } = section;
  const words = site.settings.land.status;
  const index = (key: WlSurface) => steps.findIndex((s) => s.key === key);
  const delay = (key: WlSurface) => `d${index(key) + 1}`;
  const alt = (key: WlSurface) => steps[index(key)]?.alt ?? "";
  const label = (key: WlSurface) => steps[index(key)]?.label ?? "";
  const status = section.status && section.status !== "shipped" ? section.status : null;
  return (
    <section aria-labelledby={`${id}-heading`} className="ld-hero" id={id}>
      <Slab tone="soft" />
      <div className="ld-wrap flex flex-col gap-12 max-md:gap-10">
        <div className="flex max-w-[52rem] flex-col items-start gap-6">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title as="h1" id={`${id}-heading`} mark={section.titleMark} size="display">
            {section.title}
          </Title>
          <p className="ld-lead max-w-[42rem] text-muted">{section.body}</p>
          <Actions>
            <Cta href={section.action.href} size="lg" variant="outline">
              <Palette aria-hidden="true" className="size-4.5" />
              {section.action.label}
            </Cta>
            {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
          </Actions>
          {status ? (
            <p className="flex flex-wrap items-center gap-2">
              <Status kind={status}>{words[status]}</Status>
              {section.statusNote ? (
                <span className="ld-small text-muted">{section.statusNote}</span>
              ) : null}
            </p>
          ) : null}
        </div>

        <div className="wl-switch wl-c-aquatic flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ol aria-label={section.stepsLabel} className="flex flex-wrap gap-2">
              {steps.map((s, i) => (
                <li
                  key={s.key}
                  className={cn(
                    "wl-step inline-flex h-9 items-center gap-2 rounded-full bg-surface-secondary ps-1.5 pe-3.5 text-[13px] font-semibold",
                    `d${i + 1}`,
                  )}
                >
                  <span aria-hidden="true" className="wl-num">
                    {i + 1}
                  </span>
                  {s.label}
                </li>
              ))}
            </ol>
            <label className="wl-pause inline-flex h-9 items-center rounded-full bg-surface px-3.5 text-[13px] font-semibold shadow-(--surface-shadow) transition-colors duration-150 hover:bg-surface-secondary active:scale-[0.98] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus motion-reduce:hidden motion-reduce:active:scale-100">
              <input aria-label={pause.label} className="sr-only" type="checkbox" />
              <span className="wl-paused">
                <Pause aria-hidden="true" className="size-4" />
                {pause.pause}
              </span>
              <span className="wl-play">
                <Play aria-hidden="true" className="size-4" />
                {pause.play}
              </span>
            </label>
          </div>

          <div className="grid items-start gap-8 min-[1000px]:grid-cols-[minmax(0,1fr)_300px]">
            <div className="flex min-w-0 flex-col gap-6">
              {mock.site ? (
                <div aria-label={alt("website")} className="wl-stack" role="img">
                  <BrowserFrame className="wl-c-base" url={mock.site.sharedUrl}>
                    <MiniSite own={false} site={mock.site} />
                  </BrowserFrame>
                  <BrowserFrame className={cn("wl-after", delay("website"))} url={mock.site.url}>
                    <MiniSite site={mock.site} />
                  </BrowserFrame>
                </div>
              ) : null}
              <div className="grid items-stretch gap-6 sm:grid-cols-2">
                {mock.email ? (
                  <div
                    aria-label={alt("email")}
                    className="flex flex-col items-start gap-2"
                    role="img"
                  >
                    <Tag>{label("email")}</Tag>
                    <div className="wl-stack w-full flex-1">
                      <MiniEmail
                        email={mock.email}
                        locale={site.locale}
                        own={false}
                        site={mock.site}
                      />
                      <MiniEmail
                        className={cn("wl-after", delay("email"))}
                        email={mock.email}
                        locale={site.locale}
                        site={mock.site}
                      />
                    </div>
                  </div>
                ) : null}
                {mock.invoice && mock.site ? (
                  <div
                    aria-label={alt("invoice")}
                    className="flex flex-col items-start gap-2"
                    role="img"
                  >
                    <Tag>{label("invoice")}</Tag>
                    <div className="wl-stack w-full flex-1">
                      <MiniInvoice invoice={mock.invoice} own={false} site={mock.site} />
                      <MiniInvoice
                        className={cn("wl-after", delay("invoice"))}
                        invoice={mock.invoice}
                        site={mock.site}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            {mock.app && mock.site ? (
              <div
                aria-label={alt("app")}
                className="mx-auto w-full max-w-[300px] max-md:max-w-[260px]"
                role="img"
              >
                <PhoneFrame>
                  <div className="wl-stack">
                    <MiniApp app={mock.app} locale={site.locale} own={false} site={mock.site} />
                    <div className={cn("wl-after", delay("app"))}>
                      <MiniApp app={mock.app} locale={site.locale} site={mock.site} />
                    </div>
                  </div>
                </PhoneFrame>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The small label on a tile ("Email", "Invoice"). */
function Tag({ children }: { children: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-6 items-center rounded-full bg-surface px-2.5 text-xs font-semibold shadow-(--surface-shadow)"
    >
      {children}
    </span>
  );
}
