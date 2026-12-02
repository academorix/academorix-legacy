/**
 * The page's one inverse stage, under the hero (`entSays`, LandEnterprise v2 P1 / PhoneP1–P2;
 * Night on a light page and on a dark one, ACA-2328 / ACA-2821): three statements
 * in place of figures, a sample-data caption, then the organization home and the command centre,
 * each with its caption above and its frame cut by the stage's bottom edge (the frame follows the
 * stage's Night, tray, no bar). Tablets keep the organization home alone; phones its narrower screen, cut on two edges.
 */
import { Shot } from "../../kit/shot";
import type { EntSaysSection, EntScreen } from "@/src/constants/marketing/content";

import type { SectionProps } from "../types";
import { EntChip, EntSec } from "./parts";

function Screen({
  screen,
  words,
  sizes,
  className,
}: {
  screen: EntScreen;
  words: { coming: string; beta: string };
  sizes: string;
  className?: string;
}) {
  return (
    <figure className={className ? `en-shot ${className}` : "en-shot"}>
      <figcaption className="fr-cap">
        {screen.label}
        {screen.status ? <EntChip kind={screen.status} words={words} /> : null}
      </figcaption>
      <Shot caption={false} shot={screen.shot} sizes={sizes} words={words} />
    </figure>
  );
}

export function EntSays({ section, site }: SectionProps<EntSaysSection>) {
  const words = site.settings.land.status;
  const [home, centre] = section.screens;
  return (
    <EntSec flushBottom inverse label={section.label} raised>
      <div className="en-says">
        {section.says.map((s) => (
          <div key={s.title} className="en-say">
            <i aria-hidden="true" />
            <b>{s.title}</b>
            <span>{s.text}</span>
          </div>
        ))}
      </div>
      <p className="ld-cap en-says-cap en-wide">{section.caption}</p>
      <p className="ld-cap en-says-cap en-narrow">{section.captionPhone}</p>
      <div className="en-shots en-wide">
        {home ? (
          <Screen screen={home} sizes="(max-width: 1023px) 92vw, 780px" words={words} />
        ) : null}
        {centre ? (
          <Screen className="en-shot-2" screen={centre} sizes="400px" words={words} />
        ) : null}
      </div>
      <Screen
        className="en-pshot en-narrow"
        screen={section.phoneScreen}
        sizes="100vw"
        words={words}
      />
    </EntSec>
  );
}
