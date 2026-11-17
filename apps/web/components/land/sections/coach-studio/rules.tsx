import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { StudioRulesSection } from "@/lib/marketing/content";

import { Eyebrow } from "../../kit/base";
import type { SectionProps } from "../types";

const TONE = { default: "", muted: "alt", night: "dark ld-band" } as const;

/**
 * `studioRules` — a statement beside two columns of checks (board LandCoachStudioLayersP1, "Each
 * layer keeps its own rules"). The checks read down the first column, then the second; a phone keeps
 * only the ones marked `phone`, in one column, as the phone board does.
 */
export function StudioRules({ section }: SectionProps<StudioRulesSection>) {
  const id = section.anchor ?? section._key;
  const half = Math.ceil(section.items.length / 2);
  const cols = [section.items.slice(0, half), section.items.slice(half)];
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec tight", TONE[section.tone ?? "default"])}
      id={id}
    >
      <div className="ld-wrap csl-rules">
        <div className="flex flex-col gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <h2 className="ld-h2 m-0" id={`${id}-heading`}>
            {section.title}
          </h2>
        </div>
        {cols.map((col, c) => (
          <ul key={c} className="csl-rule-list">
            {col.map((item) => (
              <li key={item.text} className={item.phone ? undefined : "max-[899px]:hidden"}>
                <Check aria-hidden="true" />
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </section>
  );
}
