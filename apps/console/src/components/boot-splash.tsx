import { SPLASH_MARK_PATHS, splashPhase } from "@academorix/brand/splash";
import { useState } from "react";

/*
 * The one loading screen (backlog W1): the React copy of the boot markup in index.html, element
 * for element and class for class (styles live in index.html's <style>, from
 * @academorix/brand/splash), so the screen does not change when React takes over from the page.
 * Academorix mark + one thin loader; with an academy, its crest and name with "by Academorix".
 */

export interface SplashAcademy {
  name: string;
  light: string | null;
  dark: string | null;
}

function Mark() {
  return (
    <svg aria-hidden="true" className="boot-mark" viewBox="0 0 64 64">
      {SPLASH_MARK_PATHS.map((d) => (
        <path d={d} key={d} />
      ))}
    </svg>
  );
}

export function BootSplash({
  label,
  academy,
  note,
}: {
  /** What a screen reader hears; the academy's name or "Academorix" when omitted. */
  label?: string;
  academy?: SplashAcademy | null;
  /** One quiet line under the loader (a first run's "Setting up…"). */
  note?: string;
}) {
  // The sweep carries on from where the page's own copy was (same clock, same period).
  const [phase] = useState(() => splashPhase(performance.now()));
  const light = academy?.light ?? academy?.dark ?? null;
  const dark = academy?.dark ?? academy?.light ?? null;
  return (
    <div
      aria-busy="true"
      aria-label={label ?? academy?.name ?? "Academorix"}
      className="boot-splash"
      data-academy={academy ? "" : undefined}
      role="status"
    >
      <div className="boot-stack">
        <img
          alt=""
          className={`boot-crest boot-crest-light${!academy?.light && academy?.dark ? " boot-tile" : ""}`}
          hidden={!light}
          src={light ?? undefined}
        />
        <img
          alt=""
          className={`boot-crest boot-crest-dark${!academy?.dark && academy?.light ? " boot-tile" : ""}`}
          hidden={!dark}
          src={dark ?? undefined}
        />
        <Mark />
        <span className="boot-name">{academy?.name}</span>
        <span className="boot-by">
          {/* The lockup word is fixed: index.html paints it before any catalogue loads. */}
          <span>by{/* i18n-ignore */}</span>
          <Mark />
          <span>Academorix</span>
        </span>
        <i className="boot-track">
          <b style={{ animationDelay: phase }} />
        </i>
        {note ? <span className="boot-note">{note}</span> : null}
      </div>
    </div>
  );
}
