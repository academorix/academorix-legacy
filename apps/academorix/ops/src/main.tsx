import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/800.css";
// Self-hosted variable faces for the scripts of the newer languages (ur, fa, hi, bn, ml, zh-Hans): the
// per-script stacks in styles.css name them first; unicode-range keeps other pages from fetching them.
import "@fontsource-variable/noto-sans-arabic/wght.css";
import "@fontsource-variable/vazirmatn/wght.css";
import "@fontsource-variable/noto-sans-devanagari/wght.css";
import "@fontsource-variable/noto-sans-bengali/wght.css";
import "@fontsource-variable/noto-sans-malayalam/wght.css";
import "@fontsource-variable/noto-sans-sc/wght.css";
import "./styles/styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
