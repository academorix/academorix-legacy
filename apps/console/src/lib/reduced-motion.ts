/**
 * Row 3.17 / ACA-312: motion that JavaScript starts (a smooth scroll, a Web Animations call) does
 * not hear the global `prefers-reduced-motion` CSS rule in styles.css, so it asks here.
 */

/** True when the person asked the system for less motion (false outside a browser). */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** The `behavior` for scrollIntoView / scrollTo: a jump under reduced motion, else smooth. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "auto" : "smooth";
}
