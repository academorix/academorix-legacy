"use client";

/**
 * The contact hero's "I am…" picker (ACA-2339): six audiences as the Pro radio cards (the control
 * the Enterprise form uses), a real radio group with its visible label; arrows move in reading
 * order. Nothing is chosen at first; a choice goes to the URL hash (`contact-audience.ts`) and the
 * desk below shows the route that fits and sets the form's topic. Focus never moves.
 *
 * Motion: the cards rise 60 ms apart from the first paint (the kit's stagger keyframes, in
 * `src/styles/land/company.css`); they press 2 %. Under reduced motion they are simply there.
 */
import { Check } from "@gravity-ui/icons";
import { Label } from "@heroui/react";
import { RadioButtonGroup } from "@heroui-pro/react/radio-button-group";
import { cn } from "@heroui/styles";
import { type CSSProperties, useId } from "react";

import type { ContactHeroSection } from "@/src/constants/marketing/content";
import type { ContactAudienceId } from "@/src/constants/marketing/content/schema/land/company.constant";

import { PRESS } from "#components/land/kit/motion";
import { chooseContactAudience, useContactAudience } from "./contact-audience";
import { CompanyIcon } from "./parts";

export function ContactPicker({ picker }: { picker: ContactHeroSection["picker"] }) {
  const chosen = useContactAudience();
  const footId = useId();
  return (
    <div className="co-hx-card co-aud-card">
      <RadioButtonGroup
        aria-describedby={picker.foot ? footId : undefined}
        className="co-aud"
        data-field="audience"
        layout="grid"
        name="audience"
        value={chosen ?? ""}
        onChange={(v) => {
          if (v) chooseContactAudience(v as ContactAudienceId);
        }}
      >
        <div className="co-aud-head">
          <Label className="co-aud-label">{picker.label}</Label>
          {picker.hint ? <span className="ld-small text-muted">{picker.hint}</span> : null}
        </div>
        {picker.audiences.map((a, i) => (
          <RadioButtonGroup.Item
            key={a.id}
            className={cn("co-aud-o", PRESS, a.tone === "warning" && "is-warn")}
            style={{ "--mo-i": i } as CSSProperties}
            value={a.id}
          >
            {a.icon ? (
              <RadioButtonGroup.ItemIcon className="co-aud-ico">
                <CompanyIcon name={a.icon} />
              </RadioButtonGroup.ItemIcon>
            ) : null}
            <RadioButtonGroup.ItemContent>
              <Label className="co-aud-t">{a.label}</Label>
            </RadioButtonGroup.ItemContent>
            <RadioButtonGroup.Indicator className="co-aud-tick">
              <Check aria-hidden="true" />
            </RadioButtonGroup.Indicator>
          </RadioButtonGroup.Item>
        ))}
      </RadioButtonGroup>
      {picker.foot ? (
        <p className="ld-small text-muted" id={footId}>
          {picker.foot}
        </p>
      ) : null}
    </div>
  );
}
