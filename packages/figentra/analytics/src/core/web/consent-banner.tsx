import { Button, Description, Label, Switch } from "@heroui/react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { useConsent } from "../react/context";

/** Every visible string of the banner. Apps with a CMS pass their own (e.g. the landing's `siteSettings.consent`). */
export interface ConsentBannerCopy {
  /** Accessible name of the category list in the preferences view. */
  regionLabel: string;
  /** Card heading ("Your privacy, your call"). */
  title: string;
  /** One- or two-line summary; the privacy-notice link follows it. */
  body: string;
  /** Heading of the preferences view. */
  preferencesTitle: string;
  /** One line under the preferences heading. */
  preferencesBody: string;
  necessary: string;
  necessaryDescription: string;
  /** The locked label beside the Necessary switch. */
  alwaysOn: string;
  analytics: string;
  analyticsDescription: string;
  replay: string;
  replayDescription: string;
  /** Ad conversion pixels (Meta Pixel, Google Ads); needed only with `offerAdvertising`. */
  advertising?: string;
  advertisingDescription?: string;
  save: string;
  acceptAll: string;
  rejectAll: string;
  /** The text button that opens the preferences view. */
  choose: string;
  /** Accessible label of the back button in the preferences view. */
  back: string;
  /** Accessible label of the close button (shown once a choice exists). */
  close: string;
}

export const DEFAULT_CONSENT_COPY: ConsentBannerCopy = {
  regionLabel: "Cookie and analytics categories",
  title: "Your privacy, your call",
  body: "We use essential storage to run the site. With your permission, we also measure how pages are used so we can improve them — never children's details.",
  preferencesTitle: "Privacy preferences",
  preferencesBody: "Choose what we may use. You can change this at any time.",
  necessary: "Necessary",
  necessaryDescription: "Keeps the site working: security, sign-in and remembering these choices.",
  alwaysOn: "Always on",
  analytics: "Analytics",
  analyticsDescription: "Anonymous usage measurement (PostHog, GA4) that shows us what to improve.",
  replay: "Session replay",
  replayDescription:
    "Masked recordings of screens to fix confusing flows. Never on medical or safeguarding screens.",
  advertising: "Advertising",
  advertisingDescription:
    "Lets Meta and Google know a visit came from our ads, so we can measure them. No profile of you is built.",
  save: "Save choices",
  acceptAll: "Accept all",
  rejectAll: "Necessary only",
  choose: "Customise",
  back: "Back",
  close: "Close",
};

/** A visible string of the banner (every field but the accessible-only `regionLabel`, `back`, `close`). */
export type ConsentCopyField = Exclude<keyof ConsentBannerCopy, "regionLabel" | "back" | "close">;

/**
 * Marks a visible string where it is drawn, for an app whose copy can be in another language than
 * the page (the console's `consent.*` texts show the approved English in a language whose legal
 * translation is not signed off: it passes its `<bdi lang="en" dir="ltr">` mark, ACA-3020). The
 * strings themselves stay plain, so the accessible names built from them are untouched.
 */
export type ConsentCopyMark = (field: ConsentCopyField, text: string) => ReactNode;

const plainCopy: ConsentCopyMark = (_field, text) => text;

export interface ConsentBannerProps {
  /** Link to the privacy notice (rendered by the app's router link). */
  policyLink?: ReactNode;
  /** Visible strings; defaults to the English copy above. */
  copy?: ConsentBannerCopy;
  /** How a visible string is drawn (default: as it is). */
  markText?: ConsentCopyMark;
  /** Offer the replay toggle (off on the landing, which never records replay). */
  offerReplay?: boolean;
  /** Offer the advertising toggle (the landing, when an ad pixel is configured). */
  offerAdvertising?: boolean;
  /** Extra classes on the card (placement is built in: bottom-start card, bottom sheet on phones). */
  className?: string;
}

/**
 * The PDPL / GDPR consent card (web). A compact, non-modal dialog at the bottom-start corner
 * (a bottom sheet with side insets on phones), so it never covers the bottom-end controls.
 * "Accept all" and "Necessary only" have equal size; "Customise" opens per-category switches in
 * place. Shown until a choice is made, and again when the person opens the settings
 * (`useConsent().openSettings`, e.g. a "Privacy choices" link) — then straight into the
 * preferences, with a close button.
 */
export function ConsentBanner({
  policyLink,
  offerReplay = true,
  offerAdvertising = false,
  className,
  copy = DEFAULT_CONSENT_COPY,
  markText = plainCopy,
}: ConsentBannerProps) {
  const show = (field: ConsentCopyField) => markText(field, copy[field] ?? "");
  const consent = useConsent();
  const { settingsOpen, closeSettings } = consent;
  const decided = consent.state.status === "set";
  const [choosing, setChoosing] = useState(false);
  const [analytics, setAnalytics] = useState(consent.state.choices.analytics);
  const [replay, setReplay] = useState(consent.state.choices.replay);
  const [advertising, setAdvertising] = useState(consent.state.choices.advertising);
  // Only render after mount: the stored choice lives in localStorage (no SSR flash).
  const mounted = useSyncExternalStore(subscribeNothing, onClient, onServer);
  // Enter transition: rendered hidden, shown on the next frame (instant under reduced motion).
  const [entered, setEntered] = useState(false);
  const titleId = useId();
  const bodyId = useId();
  const prefsTitleId = useId();
  const chooseRef = useRef<HTMLButtonElement>(null);
  const prefsHeadingRef = useRef<HTMLHeadingElement>(null);
  // Set when the preferences are left with Back / Esc: focus returns to "Customise".
  const focusChoose = useRef(false);
  // Where focus was when the settings were reopened, to hand it back on close.
  const returnFocus = useRef<HTMLElement | null>(null);

  // Follow the stored choice and the "settings open" flag (adjusted during render, not in effects).
  const [seenState, setSeenState] = useState(consent.state);
  if (seenState !== consent.state) {
    setSeenState(consent.state);
    setAnalytics(consent.state.choices.analytics);
    setReplay(consent.state.choices.replay);
    setAdvertising(consent.state.choices.advertising);
  }
  const [seenOpen, setSeenOpen] = useState(settingsOpen);
  if (seenOpen !== settingsOpen) {
    setSeenOpen(settingsOpen);
    setChoosing(settingsOpen);
  }
  // Remember where focus was when the settings were reopened; hand it back when they close.
  useEffect(() => {
    if (settingsOpen) {
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      return;
    }
    const el = returnFocus.current;
    returnFocus.current = null;
    if (el?.isConnected) el.focus();
  }, [settingsOpen]);

  const visible = mounted && consent.shouldAsk;
  if (!visible && entered) setEntered(false);
  useEffect(() => {
    if (!visible) return;
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [visible]);

  // Opening the preferences moves focus to their heading; leaving them returns it to "Customise".
  const openPreferences = useCallback(() => setChoosing(true), []);
  const leavePreferences = useCallback(() => {
    if (decided) {
      closeSettings();
      return;
    }
    focusChoose.current = true;
    setChoosing(false);
  }, [decided, closeSettings]);
  useEffect(() => {
    if (!visible) return;
    if (choosing) prefsHeadingRef.current?.focus();
    else if (focusChoose.current) chooseRef.current?.focus();
    focusChoose.current = false;
  }, [choosing, visible]);

  if (!visible) return null;

  // "Accept all" covers only what was offered: no advertising yes where no pixel is asked for.
  const acceptAll = offerAdvertising ? consent.acceptAll : () => consent.save(true, true, false);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (choosing) {
      e.stopPropagation();
      leavePreferences();
    } else if (decided) {
      e.stopPropagation();
      closeSettings();
    }
  };

  return (
    <section
      aria-describedby={choosing ? undefined : bodyId}
      aria-labelledby={choosing ? prefsTitleId : titleId}
      aria-modal="false"
      className={[
        // Phones: a bottom sheet with 12px side insets. sm+: a floating card at the bottom-start
        // corner (right in RTL), 16px from the edges, clear of the bottom-end footer controls.
        "fixed inset-x-3 bottom-3 z-50 flex max-h-[calc(100dvh-1.5rem)] flex-col overflow-y-auto",
        "sm:inset-x-auto sm:start-4 sm:bottom-4 sm:w-[min(24rem,calc(100vw-2rem))] lg:w-100",
        "rounded-(--radius-lg) bg-overlay p-5 text-overlay-foreground shadow-overlay",
        "transition-[opacity,translate] duration-200 ease-out motion-reduce:transition-none",
        entered ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
        className ?? "",
      ].join(" ")}
      data-consent-banner=""
      // which view shows, for a host's CSS: the landing restyles the main view without `:has()`,
      // which made every DOM change re-style its whole page (ACA-2449 scroll lag)
      data-view={choosing ? "preferences" : "main"}
      role="dialog"
      onKeyDown={onKeyDown}
    >
      {choosing ? (
        <Preferences
          advertising={offerAdvertising ? advertising : null}
          analytics={analytics}
          copy={copy}
          decided={decided}
          show={show}
          headingRef={prefsHeadingRef}
          offerReplay={offerReplay}
          replay={replay}
          titleId={prefsTitleId}
          onAcceptAll={acceptAll}
          onAdvertising={setAdvertising}
          onAnalytics={(on) => {
            setAnalytics(on);
            if (!on) setReplay(false);
          }}
          onBack={leavePreferences}
          onReplay={setReplay}
          onSave={() =>
            consent.save(analytics, offerReplay && replay, offerAdvertising && advertising)
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-(--radius) bg-accent text-accent-foreground"
            >
              <ShieldIcon />
            </span>
            <h2 className="min-w-0 flex-1 pt-1.5 text-base leading-snug font-semibold" id={titleId}>
              {show("title")}
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-muted" id={bodyId}>
            {show("body")} {policyLink}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-11 w-full" variant="secondary" onPress={consent.rejectAll}>
              {show("rejectAll")}
            </Button>
            <Button className="h-11 w-full" variant="primary" onPress={acceptAll}>
              {show("acceptAll")}
            </Button>
          </div>
          <Button
            ref={chooseRef}
            className="-mx-2 -mb-2 h-11 self-start px-2"
            variant="ghost"
            onPress={openPreferences}
          >
            {show("choose")}
            <ChevronIcon />
          </Button>
        </div>
      )}
    </section>
  );
}

const subscribeNothing = () => () => undefined;
const onClient = () => true;
const onServer = () => false;

function Preferences({
  copy,
  show,
  titleId,
  headingRef,
  analytics,
  replay,
  advertising,
  offerReplay,
  onAnalytics,
  onReplay,
  onAdvertising,
  onSave,
  onAcceptAll,
  onBack,
  decided,
}: {
  copy: ConsentBannerCopy;
  /** A visible string, marked by the app (`markText`). */
  show: (field: ConsentCopyField) => ReactNode;
  titleId: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** A choice already exists (reopened from a "Privacy choices" link): close instead of back. */
  decided: boolean;
  analytics: boolean;
  replay: boolean;
  /** null when advertising isn't offered. */
  advertising: boolean | null;
  offerReplay: boolean;
  onAnalytics: (on: boolean) => void;
  onReplay: (on: boolean) => void;
  onAdvertising: (on: boolean) => void;
  onSave: () => void;
  onAcceptAll: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        {decided ? null : (
          <Button
            isIconOnly
            aria-label={copy.back}
            className="-ms-2 size-11 shrink-0"
            variant="ghost"
            onPress={onBack}
          >
            <ChevronIcon back />
          </Button>
        )}
        <h2
          ref={headingRef}
          className="min-w-0 flex-1 text-base leading-snug font-semibold outline-none"
          id={titleId}
          tabIndex={-1}
        >
          {show("preferencesTitle")}
        </h2>
        {decided ? <CloseButton label={copy.close} onPress={onBack} /> : null}
      </div>
      <p className="-mt-2 text-sm text-muted">{show("preferencesBody")}</p>
      <ul
        aria-label={copy.regionLabel}
        className="flex flex-col divide-y divide-separator rounded-(--radius) bg-surface-secondary"
      >
        <li className="flex min-h-11 items-start justify-between gap-4 px-4 py-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-semibold">{show("necessary")}</span>
            <span className="text-xs leading-relaxed text-muted">
              {show("necessaryDescription")}
            </span>
          </div>
          <span className="flex shrink-0 items-center gap-2 pt-0.5">
            <span className="text-xs font-medium text-muted">{show("alwaysOn")}</span>
            <Switch isDisabled isSelected aria-label={`${copy.necessary} — ${copy.alwaysOn}`}>
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
            </Switch>
          </span>
        </li>
        <li>
          <CategorySwitch
            description={show("analyticsDescription")}
            isSelected={analytics}
            label={show("analytics")}
            onChange={onAnalytics}
          />
        </li>
        {offerReplay ? (
          <li>
            <CategorySwitch
              description={show("replayDescription")}
              isDisabled={!analytics}
              isSelected={analytics && replay}
              label={show("replay")}
              onChange={onReplay}
            />
          </li>
        ) : null}
        {advertising !== null ? (
          <li>
            <CategorySwitch
              description={
                copy.advertisingDescription ?? DEFAULT_CONSENT_COPY.advertisingDescription!
              }
              isSelected={advertising}
              label={copy.advertising ?? DEFAULT_CONSENT_COPY.advertising!}
              onChange={onAdvertising}
            />
          </li>
        ) : null}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <Button className="h-11 w-full" variant="secondary" onPress={onAcceptAll}>
          {show("acceptAll")}
        </Button>
        <Button className="h-11 w-full" variant="primary" onPress={onSave}>
          {show("save")}
        </Button>
      </div>
    </div>
  );
}

/** One category row: the whole row is the switch's label, so the tap target is the row. */
function CategorySwitch({
  label,
  description,
  isSelected,
  isDisabled,
  onChange,
}: {
  label: ReactNode;
  description: ReactNode;
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Switch className="w-full" isDisabled={isDisabled} isSelected={isSelected} onChange={onChange}>
      <Switch.Content className="flex min-h-11 w-full items-start justify-between gap-4 px-4 py-3">
        <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-start">
          <Label className="text-sm font-semibold">{label}</Label>
          <Description className="text-xs leading-relaxed text-muted">{description}</Description>
        </span>
        <Switch.Control className="mt-0.5 shrink-0">
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );
}

function CloseButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Button
      isIconOnly
      aria-label={label}
      className="-me-2 -mt-1 size-11 shrink-0"
      variant="ghost"
      onPress={onPress}
    >
      <svg aria-hidden className="size-4" fill="none" viewBox="0 0 16 16">
        <path
          d="M4 4l8 8M12 4l-8 8"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.5"
        />
      </svg>
    </Button>
  );
}

function ShieldIcon() {
  return (
    <svg aria-hidden className="size-5" fill="none" viewBox="0 0 20 20">
      <path
        d="M10 2.5l6 2.25v4.5c0 3.9-2.55 7.05-6 8.25-3.45-1.2-6-4.35-6-8.25v-4.5L10 2.5z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <path
        d="M7.25 10.1l1.9 1.9 3.6-3.75"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

/** Points "forward" (end) or "back" (start); mirrored in RTL. */
function ChevronIcon({ back = false }: { back?: boolean }) {
  return (
    <svg
      aria-hidden
      className={`size-4 ${back ? "-scale-x-100 rtl:scale-x-100" : "rtl:-scale-x-100"}`}
      fill="none"
      viewBox="0 0 16 16"
    >
      <path
        d="M6 3.5L10.5 8 6 12.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}
