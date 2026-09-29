import { Button, Label, Switch } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";

import { useConsent } from "../react/context";

/** Every visible string of the banner. Apps with a CMS pass their own (e.g. the landing's `siteSettings.consent`). */
export interface ConsentBannerCopy {
  regionLabel: string;
  title: string;
  body: string;
  necessary: string;
  analytics: string;
  replay: string;
  save: string;
  acceptAll: string;
  rejectAll: string;
  choose: string;
}

export const DEFAULT_CONSENT_COPY: ConsentBannerCopy = {
  regionLabel: "Cookie and analytics choices",
  title: "Your privacy choices",
  body: "We use necessary storage to run the site. With your permission we also measure how pages are used to improve them — never children's details.",
  necessary: "Necessary (always on)",
  analytics: "Product analytics",
  replay: "Session replay (masked; never on medical or safeguarding screens)",
  save: "Save choices",
  acceptAll: "Accept all",
  rejectAll: "Necessary only",
  choose: "Choose",
};

export interface ConsentBannerProps {
  /** Link to the privacy notice (rendered by the app's router link). */
  policyLink?: ReactNode;
  /** Visible strings; defaults to the English copy above. */
  copy?: ConsentBannerCopy;
  /** Offer the replay toggle (off on the landing, which never records replay). */
  offerReplay?: boolean;
  className?: string;
}

/**
 * The PDPL / GDPR consent banner (web). Non-modal, bottom of the viewport, equal-weight
 * "Accept all" and "Necessary only", and "Choose" for per-category switches. Shown until a
 * choice is made, and again when the person opens the settings (`useConsent().openSettings`).
 */
export function ConsentBanner({
  policyLink,
  offerReplay = true,
  className,
  copy = DEFAULT_CONSENT_COPY,
}: ConsentBannerProps) {
  const consent = useConsent();
  const [choosing, setChoosing] = useState(false);
  const [analytics, setAnalytics] = useState(consent.state.choices.analytics);
  const [replay, setReplay] = useState(consent.state.choices.replay);
  // Only render after mount: the stored choice lives in localStorage (no SSR flash).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    setAnalytics(consent.state.choices.analytics);
    setReplay(consent.state.choices.replay);
    if (consent.settingsOpen) setChoosing(true);
  }, [consent.state, consent.settingsOpen]);

  if (!mounted || !consent.shouldAsk) return null;

  return (
    <section
      aria-label={copy.regionLabel}
      className={
        className ??
        "fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-xl flex-col gap-4 rounded-lg bg-overlay p-5 text-foreground shadow-overlay sm:inset-x-6"
      }
    >
      <div className="flex flex-col gap-1.5">
        <h2 className="text-base font-semibold">{copy.title}</h2>
        <p className="text-sm text-muted">
          {copy.body} {policyLink}
        </p>
      </div>

      {choosing ? (
        <div className="flex flex-col gap-3">
          <Switch isDisabled isSelected>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Switch.Content>
              <Label>{copy.necessary}</Label>
            </Switch.Content>
          </Switch>
          <Switch
            isSelected={analytics}
            onChange={(on) => {
              setAnalytics(on);
              if (!on) setReplay(false);
            }}
          >
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Switch.Content>
              <Label>{copy.analytics}</Label>
            </Switch.Content>
          </Switch>
          {offerReplay ? (
            <Switch isDisabled={!analytics} isSelected={analytics && replay} onChange={setReplay}>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Switch.Content>
                <Label>{copy.replay}</Label>
              </Switch.Content>
            </Switch>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {choosing ? (
          <Button onPress={() => consent.save(analytics, offerReplay && replay)}>
            {copy.save}
          </Button>
        ) : (
          <Button onPress={consent.acceptAll}>{copy.acceptAll}</Button>
        )}
        <Button variant="secondary" onPress={consent.rejectAll}>
          {copy.rejectAll}
        </Button>
        {choosing ? null : (
          <Button variant="ghost" onPress={() => setChoosing(true)}>
            {copy.choose}
          </Button>
        )}
      </div>
    </section>
  );
}
