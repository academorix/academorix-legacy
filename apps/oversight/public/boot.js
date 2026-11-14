/*
 * Before first paint: the saved light / dark choice (dark is the officials' default) and the saved
 * language's lang / dir (the i18n provider keeps them in sync afterwards). Served as a file so the
 * Content-Security-Policy in _headers allows no inline script.
 */
try {
  if (localStorage.getItem("academorix.oversight.theme") === "light") {
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.add("light");
    document.documentElement.style.colorScheme = "light";
  }
} catch (e) {}
try {
  if (localStorage.getItem("academorix.oversight.locale") === "ar") {
    document.documentElement.dir = "rtl";
    document.documentElement.lang = "ar";
  }
} catch (e) {}
