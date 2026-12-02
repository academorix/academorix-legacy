import { useConsent } from "@academorix/analytics/react";
import { Button, Description, Label, Switch } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { useT, useTn } from "@/components/i18n/i18n";

/*
 * Privacy choices as a view of the account drawer (UX backlog B4), replacing the floating consent
 * card for a person who asks to change their mind. Same store and same recorded event as the
 * banner (`useConsent`): withdrawing is as easy as giving. Necessary storage is shown locked on.
 */
export function PrivacyChoicesView({ onDone }: { onDone?: () => void }) {
  const t = useT();
  const tn = useTn();
  const consent = useConsent();
  const [analytics, setAnalytics] = useState(consent.state.choices.analytics);
  const [replay, setReplay] = useState(consent.state.choices.replay);
  const [seen, setSeen] = useState(consent.state);
  // Follow the stored choice if it changes elsewhere (adjusted during render, not in an effect).
  if (seen !== consent.state) {
    setSeen(consent.state);
    setAnalytics(consent.state.choices.analytics);
    setReplay(consent.state.choices.replay);
  }

  const item = (
    id: string,
    label: ReactNode,
    description: ReactNode,
    on: boolean,
    set?: (v: boolean) => void,
  ) => (
    <li key={id} className="flex items-start justify-between gap-4 py-3">
      <div className="flex min-w-0 flex-col">
        <Label id={`privacy-${id}`}>{label}</Label>
        <Description>{description}</Description>
      </div>
      {set ? (
        <Switch aria-labelledby={`privacy-${id}`} isSelected={on} onChange={set}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
          </Switch.Content>
        </Switch>
      ) : (
        <span className="type-small shrink-0 text-muted">{tn("consent.alwaysOn")}</span>
      )}
    </li>
  );

  return (
    <div className="flex flex-col gap-3" data-testid="privacy-choices-view">
      <p className="type-small text-muted">{tn("consent.preferencesBody")}</p>
      <ul aria-label={t("consent.regionLabel")} className="divide-y divide-separator">
        {item("necessary", tn("consent.necessary"), tn("consent.necessaryDescription"), true)}
        {item(
          "analytics",
          tn("consent.analytics"),
          tn("consent.analyticsDescription"),
          analytics,
          setAnalytics,
        )}
        {item("replay", tn("consent.replay"), tn("consent.replayDescription"), replay, setReplay)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          onPress={() => {
            consent.save(analytics, replay);
            onDone?.();
          }}
        >
          {tn("consent.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            // Accept all covers only what the console offers: no advertising category here.
            consent.save(true, true, false);
            onDone?.();
          }}
        >
          {tn("consent.acceptAll")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            consent.rejectAll();
            onDone?.();
          }}
        >
          {tn("consent.rejectAll")}
        </Button>
      </div>
    </div>
  );
}
