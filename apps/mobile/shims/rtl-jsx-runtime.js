// Default text direction for every <Text> in an RTL layout (backlog 4.22).
// iOS picks a paragraph's alignment from its first strong character, so a Latin-only string
// ("Academorix", "U12") in Arabic sits on the left. `writingDirection` pins the base direction
// to the layout's, so natural alignment follows it. Wraps React's JSX runtime; metro.config.js
// serves it in place of `react/jsx-runtime`. An explicit `writingDirection` in a style wins
// because the app's style comes after ours.
const real = require("react/jsx-runtime");
// react-native itself uses the JSX runtime, so load it lazily (first <Text>), not at import.
let rn;

const base = { writingDirection: "rtl" };

function patch(type, props) {
  if (typeof type === "string") return props;
  rn ??= require("react-native");
  if (!rn.I18nManager.isRTL || type !== rn.Text) return props;
  return { ...props, style: props.style == null ? base : [base, props.style] };
}

const wrap =
  (fn) =>
  (type, props, ...rest) =>
    fn(type, patch(type, props), ...rest);

module.exports = { ...real, jsx: wrap(real.jsx), jsxs: wrap(real.jsxs) };
