"use client";

import { useConsent } from "@academorix/analytics/web";
import { Check, Lock, Xmark } from "@gravity-ui/icons";
import { Description, Label, Switch } from "@heroui/react";
import { buttonVariants, cn } from "@heroui/styles";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { localePath } from "@/lib/i18n/locale";
import type { StatesCopy } from "@/lib/marketing/content/schema/site";

import { useSiteCopy } from "../util/site-copy";

const subscribeNothing = () => () => undefined;
const onClient = () => true;
const onServer = () => false;

/** The result of the last answer, for the "saved" confirmation. */
interface Saved {
  analytics: boolean;
  advertising: boolean;
}

const btn = (variant: "secondary" | "outline") =>
  cn(
    String(buttonVariants({ variant, size: "md" }) ?? ""),
    "h-10 w-full justify-center rounded-(--radius) px-2 text-[14.5px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
  );

function StateChip({ on, children }: { on: boolean; children: string }) {
  const Icon = on ? Check : Xmark;
  return (
    <span className={cn("st-chip", on && "on")}>
      <Icon aria-hidden="true" />
      {children}
    </span>
  );
}

/**
 * The cookie banner, its preferences sheet and the "saved" confirmation (board LandConsent). The
 * same consent as before, only drawn differently: the same categories (necessary, analytics,
 * advertising where a pixel is configured; replay is never offered on the landing), the same
 * store, the same `useConsent` actions and the same rules. Three actions of one size and weight:
 * "Only what is needed", "Allow all", "Choose". Nothing is ticked for the visitor. The banner shows
 * until a choice is made and again when the footer's "Privacy choices" opens the settings (then
 * straight into the sheet). The sheet is a native modal dialog over the scrim: the page behind is
 * inert, Escape and a press on the scrim close it, and focus returns to what opened it.
 */
export function LandConsentBanner({
  copy,
  offerAdvertising,
}: {
  copy: StatesCopy["consent"];
  offerAdvertising: boolean;
}) {
  const { locale } = useSiteCopy();
  const consent = useConsent();
  const { settingsOpen, closeSettings } = consent;
  const decided = consent.state.status === "set";
  const mounted = useSyncExternalStore(subscribeNothing, onClient, onServer);
  const [choosing, setChoosing] = useState(false);
  const [analytics, setAnalytics] = useState(consent.state.choices.analytics);
  const [advertising, setAdvertising] = useState(consent.state.choices.advertising);
  const [saved, setSaved] = useState<Saved | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const sheetId = useId();

  // Follow the stored choice and the "settings open" flag (adjusted during render).
  const [seenState, setSeenState] = useState(consent.state);
  if (seenState !== consent.state) {
    setSeenState(consent.state);
    setAnalytics(consent.state.choices.analytics);
    setAdvertising(consent.state.choices.advertising);
  }
  const [seenOpen, setSeenOpen] = useState(settingsOpen);
  if (seenOpen !== settingsOpen) {
    setSeenOpen(settingsOpen);
    setChoosing(settingsOpen);
  }

  const sheetOpen = mounted && choosing;
  const bannerVisible = mounted && consent.shouldAsk && !decided && !choosing;

  // The sheet is a modal dialog: open and close it with the state; focus returns to its opener.
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (sheetOpen && !d.open) {
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      d.showModal();
    } else if (!sheetOpen && d.open) {
      d.close();
      const el = returnFocus.current;
      returnFocus.current = null;
      if (el?.isConnected) el.focus();
    }
  }, [sheetOpen]);

  // The confirmation goes by itself after a few seconds.
  useEffect(() => {
    if (!saved) return;
    const id = window.setTimeout(() => setSaved(null), 8000);
    return () => window.clearTimeout(id);
  }, [saved]);

  const leave = useCallback(() => {
    if (settingsOpen || decided) closeSettings();
    setChoosing(false);
  }, [settingsOpen, decided, closeSettings]);

  const done = (a: boolean, ad: boolean) => {
    setChoosing(false);
    setSaved({ analytics: a, advertising: ad });
  };
  // "Allow all" covers only what was offered: no advertising yes where no pixel is asked for.
  const allowAll = () => {
    if (offerAdvertising) consent.acceptAll();
    else consent.save(true, true, false);
    done(true, offerAdvertising);
  };
  const onlyNeeded = () => {
    consent.rejectAll();
    done(false, false);
  };
  const save = () => {
    consent.save(analytics, false, offerAdvertising && advertising);
    done(analytics, offerAdvertising && advertising);
  };

  if (!mounted) return null;

  const policy = (
    <Link
      className="rounded-(--radius) underline underline-offset-3 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      href={localePath("/legal/privacy", locale)}
    >
      {copy.policyLink}
    </Link>
  );

  return (
    <>
      {bannerVisible ? (
        <section
          aria-labelledby={titleId}
          className="st-consent"
          data-consent-banner=""
          role="region"
        >
          <h2 id={titleId}>{copy.title}</h2>
          <p>
            {offerAdvertising ? copy.body : copy.bodyNoAds} {copy.readThe} {policy}.
          </p>
          <div className="st-chips">
            <StateChip on>{copy.essentialOn}</StateChip>
            <StateChip on={false}>{copy.analyticsOff}</StateChip>
            {offerAdvertising ? <StateChip on={false}>{copy.advertisingOff}</StateChip> : null}
          </div>
          <div className="st-acts">
            <button className={btn("secondary")} type="button" onClick={onlyNeeded}>
              {copy.onlyNeeded}
            </button>
            <button className={btn("secondary")} type="button" onClick={allowAll}>
              {copy.allowAll}
            </button>
            <button
              ref={chooseRef}
              className={btn("outline")}
              type="button"
              onClick={() => setChoosing(true)}
            >
              {copy.choose}
            </button>
          </div>
        </section>
      ) : null}

      <dialog
        ref={dialog}
        aria-labelledby={sheetId}
        className="st-sheet-dialog"
        onCancel={(e) => {
          e.preventDefault();
          leave();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) leave();
        }}
      >
        {sheetOpen ? (
          <div className="st-sheet">
            <div className="st-sh">
              <div>
                <h2 id={sheetId}>{copy.sheetTitle}</h2>
                <p>{copy.sheetBody}</p>
              </div>
              <button
                aria-label={copy.close}
                className="st-sh-x hover:bg-default active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:active:scale-100"
                type="button"
                onClick={leave}
              >
                <Xmark aria-hidden="true" />
              </button>
            </div>
            <div className="st-opts">
              <div className="st-opt">
                <div>
                  <b>{copy.essential}</b>
                  <span className="t">{copy.essentialBody}</span>
                </div>
                <span className="st-always">
                  <Lock aria-hidden="true" />
                  {copy.alwaysOn}
                </span>
              </div>
              <OptionSwitch
                body={copy.analyticsBody}
                label={copy.analytics}
                off={copy.off}
                on={copy.on}
                selected={analytics}
                onChange={setAnalytics}
              />
              {offerAdvertising ? (
                <OptionSwitch
                  body={copy.advertisingBody}
                  label={copy.advertising}
                  off={copy.off}
                  on={copy.on}
                  selected={advertising}
                  onChange={setAdvertising}
                />
              ) : null}
            </div>
            <div className="st-acts">
              <button className={btn("secondary")} type="button" onClick={onlyNeeded}>
                {copy.onlyNeeded}
              </button>
              <button className={btn("secondary")} type="button" onClick={allowAll}>
                {copy.allowAll}
              </button>
              <button className={btn("secondary")} type="button" onClick={save}>
                {copy.save}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>

      {saved ? (
        <div className="st-toast" role="status">
          <span aria-hidden="true" className="okc">
            <Check />
          </span>
          <div>
            <b>{copy.savedTitle}</b>
            <p>{copy.savedBody}</p>
            <div className="st-chips">
              <StateChip on={saved.analytics}>
                {saved.analytics ? copy.analyticsOn : copy.analyticsOff}
              </StateChip>
              {offerAdvertising ? (
                <StateChip on={saved.advertising}>
                  {saved.advertising ? copy.advertisingOn : copy.advertisingOff}
                </StateChip>
              ) : null}
            </div>
          </div>
          <button
            aria-label={copy.savedClose}
            className="st-sh-x hover:bg-default active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:active:scale-100"
            type="button"
            onClick={() => setSaved(null)}
          >
            <Xmark aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </>
  );
}

/** One category: the whole row is the switch's label; the word On or Off stands beside the control. */
function OptionSwitch({
  label,
  body,
  on,
  off,
  selected,
  onChange,
}: {
  label: string;
  body: string;
  on: string;
  off: string;
  selected: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Switch className="w-full" isSelected={selected} onChange={onChange}>
      <Switch.Content className="st-opt w-full">
        <span className="flex min-w-0 flex-col items-start gap-0.5 text-start">
          <Label className="st-opt-l">{label}</Label>
          <Description className="st-opt-d">{body}</Description>
        </span>
        <span className="st-sw">
          <span aria-hidden="true">{selected ? on : off}</span>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </span>
      </Switch.Content>
    </Switch>
  );
}
