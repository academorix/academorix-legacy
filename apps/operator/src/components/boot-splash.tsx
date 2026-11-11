import { SPLASH_MARK_PATHS, splashPhase } from "@academorix/brand/splash";
import { useState } from "react";

/*
 * The one loading screen (backlog W1): the React copy of the boot markup in index.html, element
 * for element (styles are in index.html's <style>, from @academorix/brand/splash), so the screen
 * does not change when React takes over. Ops has no academy state: the Academorix mark only.
 */
function Mark() {
  return (
    <svg aria-hidden="true" className="boot-mark" viewBox="0 0 64 64">
      {SPLASH_MARK_PATHS.map((d) => (
        <path d={d} key={d} />
      ))}
    </svg>
  );
}

export function BootSplash({ label }: { label: string }) {
  // The sweep carries on from where the page's own copy was (same clock, same period).
  const [phase] = useState(() => splashPhase(performance.now()));
  return (
    <div aria-busy="true" aria-label={label} className="boot-splash" role="status">
      <div className="boot-stack">
        <img alt="" className="boot-crest boot-crest-light" hidden />
        <img alt="" className="boot-crest boot-crest-dark" hidden />
        <Mark />
        <span className="boot-name" />
        <span className="boot-by">
          <span>by</span>
          <Mark />
          <span>Academorix</span>
        </span>
        <i className="boot-track">
          <b style={{ animationDelay: phase }} />
        </i>
      </div>
    </div>
  );
}
