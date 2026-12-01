/**
 * Where we are, drawn (ACA-2339): a plate of the Emirates coast in brand tokens only (the
 * water on the lean, the land, a light grid, the lime slash and the pin), so it follows light and
 * dark with no second file, no map tiles and no third party. It replaces the small grey map.
 *
 * The drawing is decorative (`aria-hidden`); the caption names the place in words. It is a
 * drawing, not a map: no streets, no exact address. The pin lands once when the plate comes into
 * view (the kit's `Land`, --motion-sprint, --ease-burst); it never pulses. Reduced motion: the pin
 * is simply there. A map does not mirror right to left (the coast stays where it is).
 *
 * Server component.
 */
import { Land } from "#components/land/kit/motion";

/** The coast, from the east edge down to the west (viewBox 600 × 380). */
const COAST =
  "M600 40 C 520 60, 470 90, 430 120 C 395 146, 380 160, 352 168 C 320 178, 300 196, 270 226 C 240 256, 190 276, 120 290 C 70 300, 30 320, 0 340";

export function PlacePlate({
  place,
  id,
}: {
  place: { title: string; body?: string; zone?: string };
  /** The caption's id (the figure is named by it). */
  id: string;
}) {
  return (
    <figure aria-labelledby={id} className="co-hx-card co-plate">
      <svg
        aria-hidden="true"
        className="co-plate-map"
        focusable="false"
        preserveAspectRatio="xMidYMid slice"
        viewBox="0 0 600 380"
      >
        <defs>
          <pattern
            height="14"
            id={`${id}-water`}
            patternTransform="skewX(-12)"
            patternUnits="userSpaceOnUse"
            width="14"
          >
            <path className="co-plate-wave" d="M0 7h7" />
          </pattern>
        </defs>
        <rect className="co-plate-sea" height="380" width="600" />
        <rect fill={`url(#${id}-water)`} height="380" width="600" />
        <path
          className="co-plate-grid"
          d="M0 60h600M0 140h600M0 220h600M0 300h600M100 0v380M220 0v380M340 0v380M460 0v380"
        />
        <path className="co-plate-land" d={`${COAST} L0 380 L600 380 Z`} />
        <path className="co-plate-coast" d={COAST} />
        <path className="co-plate-road" d="M520 380 L560 60" />
        <rect
          className="co-plate-slash"
          height="300"
          transform="translate(388 70) skewX(-12)"
          width="34"
        />
        <circle className="co-plate-halo" cx="372" cy="176" r="18" />
      </svg>
      {/* rtl-physical: the pin sits on the drawing's own coordinates (62 %, 46 %), which never mirror */}
      <span aria-hidden="true" className="co-plate-pin" style={{ left: "62%", top: "46.3%" }}>
        <Land>
          <svg focusable="false" viewBox="0 0 32 44">
            <path
              className="co-plate-pin-body"
              d="M16 43s-15-14.5-15-26a15 15 0 0 1 30 0c0 11.5-15 26-15 26z"
            />
            <circle className="co-plate-pin-dot" cx="16" cy="16" r="6" />
          </svg>
        </Land>
      </span>
      {place.zone ? (
        <span className="co-plate-zone" dir="ltr">
          {place.zone}
        </span>
      ) : null}
      <figcaption className="co-plate-tag" id={id}>
        <b>{place.title}</b>
        {place.body ? <span>{place.body}</span> : null}
      </figcaption>
    </figure>
  );
}
