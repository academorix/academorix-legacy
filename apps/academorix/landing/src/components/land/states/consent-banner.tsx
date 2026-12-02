"use client";

import { useConsent } from "@academorix/analytics/web";
import { Check, Lock, Xmark } from "@gravity-ui/icons";
import { Button, Description, Label, Modal, Switch } from "@heroui/react";
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { localePath } from "@/src/functions/i18n/locale.function";
import type { StatesCopy } from "@/src/constants/marketing/content/schema/site.constant";

import { LegalText } from "../util/legal-lang";
import { useSiteCopy } from "../util/site-copy";
import {
  allowAll,
  bannerFlags,
  closesSettingsOnLeave,
  followSettings,
  onlyNeeded,
  onSheetOpenChange,
  saveChoices,
  type Saved,
} from "./consent-banner-logic";

const subscribeNothing = () => () => undefined;
const onClient = () => true;
const onServer = () => false;

/** One action of the banner and of the sheet: the same size, the same width, never a different weight. */
const ACT = "w-full justify-center px-2 whitespace-nowrap";

function StateChip({ on, children }: { on: boolean; children: string }) {
  const Icon = on ? Check : Xmark;
  return (
    <span className={cn("st-chip", on && "on")}>
      <Icon aria-hidden="true" />
      <LegalText>{children}</LegalText>
    </span>
  );
}

/**
 * The cookie banner, its preferences sheet and the "saved" confirmation (board LandConsent). The
 * same consent as before, only drawn differently: the same categories (necessary, analytics,
 * advertising where a pixel is configured; replay is never offered on the landing), the same
 * store, the same `useConsent` actions and the same rules. "Only what is needed" and "Allow all"
 * are equal flat secondary buttons, "Choose" is the quiet one. Nothing is ticked for the visitor.
 * The banner shows until a choice is made and again when the footer's "Privacy choices" opens the
 * settings (then straight into the sheet). The sheet is a library Modal over the scrim (React Aria): the page
 * behind is inert, Escape and a press on the scrim close it (`onOpenChange` runs the banner's own
 * "leave" rules) and focus returns to what opened it. The decisions are plain functions in
 * `consent-banner-logic.ts`, replayed against the earlier rules by `scripts/__tests__/consent-banner.test.mjs`.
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
  const titleId = useId();
  // The banner is hidden while its sheet is open, so the Modal cannot give focus back to "Choose"
  // (the button is gone): the banner does it itself when it comes back without an answer.
  const chooseRef = useRef<HTMLButtonElement>(null);
  const fromBanner = useRef(false);

  // Follow the stored choice and the "settings open" flag (adjusted during render).
  const [seenState, setSeenState] = useState(consent.state);
  if (seenState !== consent.state) {
    setSeenState(consent.state);
    setAnalytics(consent.state.choices.analytics);
    setAdvertising(consent.state.choices.advertising);
  }
  const [seenOpen, setSeenOpen] = useState(settingsOpen);
  const followed = followSettings(seenOpen, settingsOpen, choosing);
  if (followed.seenOpen !== seenOpen) {
    setSeenOpen(followed.seenOpen);
    setChoosing(followed.choosing);
  }

  const { sheetOpen, bannerVisible } = bannerFlags({
    mounted,
    shouldAsk: consent.shouldAsk,
    decided,
    choosing,
  });

  useEffect(() => {
    if (!bannerVisible || !fromBanner.current) return;
    fromBanner.current = false;
    chooseRef.current?.focus();
  }, [bannerVisible]);

  // The confirmation goes by itself after a few seconds.
  useEffect(() => {
    if (!saved) return;
    const id = window.setTimeout(() => setSaved(null), 8000);
    return () => window.clearTimeout(id);
  }, [saved]);

  // Leaving without Save drops what the switches were turned to: they show what is stored again, so
  // the sheet never says "off" while analytics is still allowed (follow-up 8).
  const stored = consent.state.choices;
  const leave = useCallback(() => {
    if (closesSettingsOnLeave({ settingsOpen, decided })) closeSettings();
    setChoosing(false);
    setAnalytics(stored.analytics);
    setAdvertising(stored.advertising);
  }, [settingsOpen, decided, closeSettings, stored.analytics, stored.advertising]);

  // The store first, then the banner's own state: the order the answers always had.
  const done = (result: Saved) => {
    fromBanner.current = false;
    setChoosing(false);
    setSaved(result);
  };
  const onAllowAll = () => done(allowAll(consent, offerAdvertising));
  const onOnlyNeeded = () => done(onlyNeeded(consent));
  const onSave = () => done(saveChoices(consent, { analytics, advertising, offerAdvertising }));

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
          {/* Consent text: the approved English, marked and isolated, in a language with no native
              review; only the words, so the banner's layout keeps the page's direction. */}
          <h2 id={titleId}>
            <LegalText>{copy.title}</LegalText>
          </h2>
          <p>
            <LegalText>
              {offerAdvertising ? copy.body : copy.bodyNoAds} {copy.readThe} {policy}.
            </LegalText>
          </p>
          <div className="st-chips">
            <StateChip on>{copy.essentialOn}</StateChip>
            <StateChip on={false}>{copy.analyticsOff}</StateChip>
            {offerAdvertising ? <StateChip on={false}>{copy.advertisingOff}</StateChip> : null}
          </div>
          <div className="st-acts">
            <Button className={ACT} variant="secondary" onPress={onOnlyNeeded}>
              <LegalText>{copy.onlyNeeded}</LegalText>
            </Button>
            <Button className={ACT} variant="secondary" onPress={onAllowAll}>
              <LegalText>{copy.allowAll}</LegalText>
            </Button>
            <Button
              ref={chooseRef}
              className={ACT}
              variant="ghost"
              onPress={() => {
                fromBanner.current = true;
                setChoosing(true);
              }}
            >
              <LegalText>{copy.choose}</LegalText>
            </Button>
          </div>
        </section>
      ) : null}

      <Modal.Backdrop isOpen={sheetOpen} onOpenChange={(open) => onSheetOpenChange(open, leave)}>
        <Modal.Container size="lg">
          <Modal.Dialog className="st-sheet">
            <Modal.CloseTrigger aria-label={copy.close} />
            <Modal.Header className="st-sh">
              <Modal.Heading>
                <LegalText>{copy.sheetTitle}</LegalText>
              </Modal.Heading>
              <p>
                <LegalText>{copy.sheetBody}</LegalText>
              </p>
            </Modal.Header>
            <Modal.Body className="st-opts">
              <div className="st-opt">
                <div>
                  <b>
                    <LegalText>{copy.essential}</LegalText>
                  </b>
                  <LegalText className="t">{copy.essentialBody}</LegalText>
                </div>
                <span className="st-always">
                  <Lock aria-hidden="true" />
                  <LegalText>{copy.alwaysOn}</LegalText>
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
            </Modal.Body>
            <Modal.Footer className="st-acts">
              <Button className={ACT} variant="secondary" onPress={onOnlyNeeded}>
                <LegalText>{copy.onlyNeeded}</LegalText>
              </Button>
              <Button className={ACT} variant="secondary" onPress={onAllowAll}>
                <LegalText>{copy.allowAll}</LegalText>
              </Button>
              <Button className={ACT} variant="secondary" onPress={onSave}>
                <LegalText>{copy.save}</LegalText>
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {saved ? (
        <div className="st-toast" role="status">
          <span aria-hidden="true" className="okc">
            <Check />
          </span>
          <div>
            <b>
              <LegalText>{copy.savedTitle}</LegalText>
            </b>
            <p>
              <LegalText>{copy.savedBody}</LegalText>
            </p>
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
          <Button
            isIconOnly
            aria-label={copy.savedClose}
            className="st-sh-x"
            size="sm"
            variant="ghost"
            onPress={() => setSaved(null)}
          >
            <Xmark aria-hidden="true" />
          </Button>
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
          <Label className="st-opt-l">
            <LegalText>{label}</LegalText>
          </Label>
          <Description className="st-opt-d">
            <LegalText>{body}</LegalText>
          </Description>
        </span>
        <span className="st-sw">
          <span aria-hidden="true">
            <LegalText>{selected ? on : off}</LegalText>
          </span>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </span>
      </Switch.Content>
    </Switch>
  );
}
