/**
 * `wlPlaces` — where families meet the brand (board LandWhiteLabelP1, "Your name in the browser,
 * the inbox and the app"): one row each for the browser, the inbox and the phone, the words beside
 * one screen, the screen on alternating sides. Console screens sit light in their tray; the phone
 * stands whole with the academy it found lifted under the phone's found card, inside the phone's
 * edges (ACA-2335; PAGE-TYPES section 7). Captions under the frames.
 */
import { cn } from "@heroui/styles";
import Image from "next/image";

import type { ProductShot, WlPlaceRow, WlPlacesSection } from "@/src/constants/marketing/content";

import { Cap, Checks, Eyebrow, Section, Status, Title } from "#components/land/kit/base";
import { PhoneCrop } from "#components/land/kit/frames";
import { LiveShot, liveShotKey } from "#components/land/kit/live-shot";
import { Shot, type StatusWords } from "#components/land/kit/shot";
import type { SectionProps } from "../types";

/** The crest the phone's found card shows for the academy (board LandWhiteLabelP1), drawn again
 * for the lifted label so one academy has one crest in the picture (ACA-2335). */
function FoundCrest() {
  return (
    <span aria-hidden="true" className="wl-found-crest">
      <svg viewBox="0 0 36 40">
        <path className="wl-shield" d="M2 2h32v20c0 9-7 14-16 17C9 36 2 31 2 22z" />
        <path className="wl-mark" d="M12 28l6-17 6 17h-4l-2-6-2 6z" />
      </svg>
    </span>
  );
}

/** The phone screen, live when the board's markup exists, else its picture. */
function PhoneScreen({ shot }: { shot: ProductShot }) {
  const live = liveShotKey(shot.src);
  return live ? (
    <LiveShot alt={shot.alt} name={live} theme={shot.theme} />
  ) : (
    <Image alt={shot.alt} height={shot.height} sizes="340px" src={shot.src} width={shot.width} />
  );
}

function Media({ row, words }: { row: WlPlaceRow; words: StatusWords }) {
  const { shot, lift } = row;
  if ((shot.frame === "phone" || shot.frame === "android") && lift) {
    return (
      <figure className="ld-shot wl-place-phone">
        <PhoneCrop
          lift={
            <div aria-label={lift.alt} className="wl-found" role="img">
              <FoundCrest />
              <span aria-hidden="true" className="flex min-w-0 flex-col gap-0.5">
                <b>{lift.name}</b>
                <span className="ld-fine text-muted">{lift.note}</span>
              </span>
            </div>
          }
          liftClassName="wl-found-lift"
          show={typeof shot.crop === "number" ? shot.crop : undefined}
          theme={shot.theme}
          width={320}
        >
          <PhoneScreen shot={shot} />
        </PhoneCrop>
        {shot.caption ? <Cap>{shot.caption}</Cap> : null}
      </figure>
    );
  }
  return (
    <Shot className="w-full" shot={shot} sizes="(max-width: 899px) 92vw, 680px" words={words} />
  );
}

export function WlPlaces({ section, site }: SectionProps<WlPlacesSection>) {
  const words = site.settings.land.status;
  const chip = (s?: WlPlaceRow["status"]) =>
    s && s !== "shipped" ? <Status kind={s}>{words[s]}</Status> : null;
  return (
    <Section section={section}>
      <div className="flex flex-col gap-(--ld-sec)">
        {section.rows.map((row, i) => (
          <div
            key={row.title}
            className={cn("ld-frow wl-place items-center", i % 2 === 1 && "flip")}
            id={row.anchor}
          >
            <div className="ld-ftext">
              <Eyebrow>{row.eyebrow}</Eyebrow>
              <Title as="h3" size="h2">
                {row.title}
              </Title>
              <p className="ld-body text-muted">{row.body}</p>
              {row.checks?.length ? <Checks items={row.checks} /> : null}
              {row.status ? <p className="flex">{chip(row.status)}</p> : null}
              {row.card ? (
                <div className="ld-feat mt-2 gap-3!">
                  <span className="flex w-full items-center justify-between gap-3">
                    <b className="ld-h4">{row.card.title}</b>
                    {chip(row.card.status)}
                  </span>
                  <p className="ld-small">{row.card.body}</p>
                </div>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-col items-center">
              <Media row={row} words={words} />
            </div>
          </div>
        ))}
      </div>
    </Section>
  );
}
