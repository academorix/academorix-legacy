/*
 * Before first paint: the saved light / dark / system choice (dark is the officials' default; system
 * follows the device) and the saved language's lang / dir (the i18n provider keeps them in sync
 * afterwards). Served as a file so the Content-Security-Policy in _headers allows no inline script.
 */
try {
  const theme = localStorage.getItem("academorix.oversight.theme");
  if (
    theme === "light" ||
    (theme === "system" &&
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: light)").matches)
  ) {
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.add("light");
    document.documentElement.style.colorScheme = "light";
  }
} catch (e) {}
try {
  // The saved density (comfortable, compact, dense; src/functions/density.function.ts), so the page is never
  // drawn at one density and then redrawn at another.
  const density = localStorage.getItem("academorix.oversight.density");
  document.documentElement.dataset.density =
    density === "compact" || density === "dense" ? density : "comfortable";
} catch (e) {
  document.documentElement.dataset.density = "comfortable";
}
try {
  // The fifteen languages and the QA pseudo-locales (src/functions/locales.function.ts holds the same lists; a test
  // keeps the two equal). A pseudo-locale is English text, so its lang is "en".
  const LANGUAGES = "en ar hi ur bn ml fil fa ru zh-Hans fr es pt-BR de tr en-XA ar-XB".split(" ");
  const RTL = "ar ur fa ar-XB".split(" ");
  const saved = localStorage.getItem("academorix.oversight.locale");
  if (saved && LANGUAGES.indexOf(saved) >= 0) {
    document.documentElement.lang = saved === "en-XA" || saved === "ar-XB" ? "en" : saved;
    document.documentElement.dir = RTL.indexOf(saved) >= 0 ? "rtl" : "ltr";
  }
} catch (e) {}
