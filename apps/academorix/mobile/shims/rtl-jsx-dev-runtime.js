// Dev twin of rtl-jsx-runtime.js (`react/jsx-dev-runtime`): same Text default, see that file.
const real = require("react/jsx-dev-runtime");
// react-native itself uses the JSX runtime, so load it lazily (first <Text>), not at import.
let rn;

const base = { writingDirection: "rtl" };

function patch(type, props) {
  if (typeof type === "string") return props;
  rn ??= require("react-native");
  if (!rn.I18nManager.isRTL || type !== rn.Text) return props;
  return { ...props, style: props.style == null ? base : [base, props.style] };
}

module.exports = {
  ...real,
  jsxDEV: (type, props, ...rest) => real.jsxDEV(type, patch(type, props), ...rest),
};
