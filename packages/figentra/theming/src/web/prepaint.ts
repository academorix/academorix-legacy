/*
 * The Pre-paint Script (5.2): an inline <script> in the document head that applies the stored
 * Pre-paint Theme before the stylesheet paints anything. No record → the stylesheet's baseline
 * (5.3; the runtime then switches with one animated transition). ES5, no dependencies.
 */

export interface PrePaintOptions {
  /** Storage prefix, as passed to `createThemeStorage`. */
  prefix: string;
  /** A pre-theming "light" | "dark" key still honoured when no record exists yet. */
  legacyModeKey?: string;
  /** Mode when nothing is stored; `system` follows the device. */
  defaultMode: "light" | "dark" | "system";
}

export function prePaintScript(o: PrePaintOptions): string {
  const P = JSON.stringify(o.prefix);
  const L = JSON.stringify(o.legacyModeKey ?? "");
  const D = JSON.stringify(o.defaultMode);
  return `(function(){try{var d=document.documentElement,s=window.localStorage,P=${P},L=${L},m=${D},r=null,id=s.getItem(P+".theme.active");if(id){var raw=s.getItem(P+".theme."+id);if(raw){r=JSON.parse(raw);if(!r||r.v!==1)r=null}}if(r){m=r.mode}else if(L){var lm=s.getItem(L);if(lm==="light"||lm==="dark")m=lm}if(m==="system")m=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.classList.remove("dark","light");d.classList.add(m);d.style.colorScheme=m;if(r){var v=r.vars[m]||{};for(var k in v)if(Object.prototype.hasOwnProperty.call(v,k))d.style.setProperty(k,v[k]);if(r.fontSize)d.style.fontSize=r.fontSize;d.setAttribute("data-theme-hash",r.hash)}}catch(e){}})();`;
}
