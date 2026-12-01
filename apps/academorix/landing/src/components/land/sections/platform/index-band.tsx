/**
 * `platformIndex` — every capability of the platform (ACA-2306, "Module index" in
 * apps/academorix/help/src/internal/standards/ui.md 5g.2): the band's head, an area filter, then one ruled column per area, its
 * name and count in the head and every capability as a plain link row (plan, add-on and beta chips
 * only). Every capability a band names is here too, so the bands can show three to five and stay
 * focused. Server-rendered complete; the filter (`./index-client`) only hides columns.
 *
 * Motion: none besides hover (the underline and the arrow's nudge, `--motion-quick`).
 */
import { ArrowRight } from "@gravity-ui/icons";

import type { PlatformIndexSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { IndexFilter } from "./index-client";
import { SplitHead } from "./overview";
import { Chip } from "./parts";

export function PlatformIndex({ section }: SectionProps<PlatformIndexSection>) {
  const id = section.anchor ?? section._key;
  const columns = section.groups.map((g) => ({
    key: g.key,
    title: g.title,
    node: (
      <>
        <h3 className="pf-idx-h">
          <span>{g.title}</span>
          <span className="pf-idx-n">{g.items.length}</span>
        </h3>
        <ul>
          {g.items.map((it) => (
            <li key={it._key ?? it.title}>
              <SmartLink className="pf-idx-a" href={it.href} icon={false}>
                <span className="pf-idx-nm">{it.title}</span>
                {it.chip ? <Chip chip={it.chip} /> : null}
                <ArrowRight aria-hidden="true" className="pf-idx-arrow rtl:-scale-x-100" />
              </SmartLink>
            </li>
          ))}
        </ul>
      </>
    ),
  }));
  return (
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <IndexFilter allLabel={section.allLabel} columns={columns} label={section.filterLabel} />
    </Section>
  );
}
