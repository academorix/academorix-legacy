import type { ReactNode } from "react";

/*
 * THE "Works with" marquee (owner, 19 Nov, I1; lead's limits), one part for every page that lists
 * integrations: ONE row, a continuous slow scroll (about 40 s a loop), paused on hover and focus, with
 * faded edges; REAL logos at one height on the ground, in MONOCHROME, no boxes and no letter avatars (an
 * item REQUIRES a `logo` element: there is no fallback glyph); a "Coming" logo sits in the same row with a
 * small chip; reduced motion makes it a still, wrapped row; Arabic scrolls the other way; every logo has
 * accessible text (its `name`). THE LIMITS (lead, 19 Nov): only providers we really integrate with in
 * code (the services inventory is the source), NEVER a customer's or an academy's logo (owner rule of 15
 * Nov: no customer logos or figures), each vendor's own mark under its brand terms. The words (`label`,
 * `comingLabel`) are the app's. All of it is `parts.css`.
 */
export interface LogoMarqueeItem {
  id: string;
  /** The provider's name: the accessible name of the logo. */
  name: string;
  /** The real logo: an `<img>` or an inline `<svg>` the caller draws (it gets the one height). */
  logo: ReactNode;
  href?: string;
  /** Not available yet: a small chip sits inline after the logo. */
  coming?: boolean;
}

function Track({
  items,
  comingLabel,
  duplicate = false,
}: {
  items: readonly LogoMarqueeItem[];
  comingLabel: string;
  duplicate?: boolean;
}) {
  return (
    <ul
      aria-hidden={duplicate || undefined}
      className="logo-marquee__track"
      data-copy={duplicate ? "duplicate" : "main"}
      // The second copy only makes the loop seamless: nothing in it can take focus.
      {...(duplicate ? { inert: true } : {})}
    >
      {items.map((item) => {
        const content = (
          <>
            <span aria-label={item.name} className="logo-marquee__logo" role="img">
              {item.logo}
            </span>
            {item.coming ? <span className="logo-marquee__coming">{comingLabel}</span> : null}
          </>
        );
        return (
          <li key={item.id}>
            {item.href ? (
              <a className="logo-marquee__item" href={item.href}>
                {content}
              </a>
            ) : (
              <span className="logo-marquee__item">{content}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function LogoMarquee({
  items,
  label,
  comingLabel,
  durationSeconds = 40,
  className,
}: {
  items: readonly LogoMarqueeItem[];
  /** The region's accessible name ("Works with"). */
  label: string;
  /** The chip word for a logo that is not available yet ("Coming"). */
  comingLabel: string;
  /** Seconds per loop (about 40). */
  durationSeconds?: number;
  className?: string;
}) {
  return (
    <div
      aria-label={label}
      className={["logo-marquee", className].filter(Boolean).join(" ")}
      role="group"
      style={{ ["--marquee-duration" as string]: `${durationSeconds}s` }}
    >
      <div className="logo-marquee__rail">
        <Track comingLabel={comingLabel} items={items} />
        <Track duplicate comingLabel={comingLabel} items={items} />
      </div>
    </div>
  );
}
