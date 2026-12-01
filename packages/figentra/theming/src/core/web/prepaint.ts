/*
 * The Pre-paint Script (5.2): an inline <script> in the document head that applies the stored
 * Pre-paint Theme before the stylesheet paints anything. No record → the stylesheet's baseline
 * (5.3; the runtime then switches with one animated transition). ES5, no dependencies.
 */

import { PREPAINT_VERSION } from "./vars";

export interface PrePaintOptions {
  /** Storage prefix, as passed to `createThemeStorage`. */
  prefix: string;
  /** A pre-theming "light" | "dark" key still honoured when no record exists yet. */
  legacyModeKey?: string;
  /**
   * Name of a "signed in" hint cookie (value `1`). When set, the stored theme is painted only
   * while the cookie is present: a session that ended while the browser was closed leaves no
   * stale academy on the sign-in page. Unset: the stored theme always paints.
   */
  signedInCookie?: string;
  /** Mode when nothing is stored. */
  defaultMode: "light" | "dark";
}

export function prePaintScript(o: PrePaintOptions): string {
  const P = JSON.stringify(o.prefix);
  const L = JSON.stringify(o.legacyModeKey ?? "");
  const D = JSON.stringify(o.defaultMode);
  const C = JSON.stringify(o.signedInCookie ?? "");
  return `(function(){try{var d=document.documentElement,s=window.localStorage,P=${P},L=${L},m=${D},r=null,C=${C},ok=!C,id=null;if(C){var cs=(document.cookie||"").split(/;\\s*/);for(var i=0;i<cs.length;i++)if(cs[i]===C+"=1")ok=true}if(ok)id=s.getItem(P+".theme.active");if(id){var raw=s.getItem(P+".theme."+id);if(raw){r=JSON.parse(raw);if(!r||r.v!==${PREPAINT_VERSION})r=null}}if(r){m=r.mode}else if(L){var lm=s.getItem(L);if(lm==="light"||lm==="dark")m=lm}if(m==="system")m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.classList.remove("dark","light");d.classList.add(m);d.style.colorScheme=m;if(r){var v=r.vars[m]||{};for(var k in v)if(Object.prototype.hasOwnProperty.call(v,k))d.style.setProperty(k,v[k]);if(r.fontSize)d.style.fontSize=r.fontSize;if(r.font)d.setAttribute("data-academy-font",r.font);d.setAttribute("data-theme-hash",r.hash);if(r.tc&&r.tc[m]&&document.querySelectorAll){var ms=document.querySelectorAll('meta[name="theme-color"]');for(var j=0;j<ms.length;j++)ms[j].setAttribute("content",r.tc[m])}}}catch(e){}})();`;
}
