import { Check, CircleCheck, EyeSlash } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Image from "next/image";

import type { RoleVisibilitySection, VisibilityLevel } from "@/src/constants/marketing/content";
import { PHOTOS } from "@/src/functions/marketing/photos.function";

import { Eyebrow, More, Section, Title } from "../../kit/base";
import { hasPhoto } from "../../kit/photo";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

type Row = RoleVisibilitySection["rows"][number];

/**
 * A row's face: staff show their official photo from the library with the verified mark; an
 * athlete or a family member their drawn avatar (never a photo); "nobody" a crossed-out eye.
 * Decorative: the row names the person beside it. The photo goes through `hasPhoto`, so a child
 * photo id (from the CMS too) never draws (ACA-3136).
 */
function Face({ row }: { row: Row }) {
  const photo = row.photo;
  const meta = hasPhoto(photo) ? PHOTOS[photo] : null;
  if (meta) {
    return (
      <span aria-hidden="true" className="ro-face">
        <Image
          alt=""
          height={80}
          sizes="40px"
          src={meta.src}
          style={{ objectPosition: meta.focus ?? "50% 30%" }}
          width={80}
        />
        <span className="ro-vf">
          <Check />
        </span>
      </span>
    );
  }
  if (row.avatar) {
    return (
      <span aria-hidden="true" className="ro-face">
        <Image unoptimized alt="" height={40} src={row.avatar} width={40} />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="ro-no">
      <EyeSlash />
    </span>
  );
}

/** The chip's tone per level: always words, an icon on the full view (colour is never alone). */
const CHIP: Record<VisibilityLevel, string> = {
  full: "ok",
  shared: "",
  limited: "",
  none: "bad",
};

/**
 * `roleVisibility` — who sees this person's data, on night: the heading, a sentence, the short
 * rules and a link on the reading-start side; on the other, one row per kind of person (face,
 * who, what they see, a chip) and a caption under it. Stacked on a phone, the chip under the words.
 */
export function RoleVisibility({ section }: SectionProps<RoleVisibilitySection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} section={section} tight tone={section.tone ?? "night"}>
      <div className="ld-frow">
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          {section.title ? (
            <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
              {section.title}
            </Title>
          ) : null}
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <ul className="flex flex-col gap-4">
            {section.points.map((p) => (
              <li key={p.title} className="flex flex-col gap-1.5">
                <h3 className="ld-h4">{p.title}</h3>
                <p className="ld-small text-muted">{withFacts(p.body)}</p>
              </li>
            ))}
          </ul>
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
        <figure className="flex min-w-0 flex-col gap-3">
          <ul className="ro-vis">
            {section.rows.map((r) => (
              <li key={r.who} className="ro-vr">
                <Face row={r} />
                <span className="min-w-0">
                  <b>{r.who}</b>
                  <small>{withFacts(r.body)}</small>
                </span>
                <span className={cn("ld-st", CHIP[r.level])}>
                  {r.level === "full" ? <CircleCheck aria-hidden="true" /> : null}
                  {r.chip}
                </span>
              </li>
            ))}
          </ul>
          {section.caption ? <figcaption className="ld-cap">{section.caption}</figcaption> : null}
        </figure>
      </div>
    </Section>
  );
}
