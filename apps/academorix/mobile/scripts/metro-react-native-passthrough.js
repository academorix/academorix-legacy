// Packages whose `import … from "react-native"` must reach React Native itself, not Uniwind.
//
// On native, Uniwind Pro's resolver (uniwind-pro/dist/metro/index.mjs, `nativeResolver`) sends
// every `react-native` import from outside react-native to `uniwind/components`. That module
// re-exports React Native one getter at a time, and Uniwind Pro 1.7.0 has no `AssetRegistry`,
// which React Native 0.88 added to its public index. expo-asset 58 reads it from there
// (`import { AssetRegistry } from "react-native"`, build/Asset.js), so `Asset.fromModule` threw
// "Cannot read property 'getAssetByID' of undefined", `useFonts` failed before any font was
// registered, and every brand font fell back to the system font (vc38, Android).
// expo-asset renders no component, so it loses nothing by skipping Uniwind.
const PASSTHROUGH_PACKAGES = ["expo-asset"];

/** True when `originModulePath` is inside one of the packages above. */
function bypassesUniwind(moduleName, originModulePath) {
  if (moduleName !== "react-native") return false;
  const path = originModulePath.split("\\").join("/");
  return PASSTHROUGH_PACKAGES.some(
    (pkg) => path.includes(`/node_modules/${pkg}/`) || path.includes(`/node_modules/.pnpm/${pkg}@`),
  );
}

module.exports = { PASSTHROUGH_PACKAGES, bypassesUniwind };
