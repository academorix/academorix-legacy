// Learn more https://docs.expo.io/guides/customizing-metro
const path = require("path");
// Sentry wraps Expo's default config: it adds debug ids so source maps match (ADR 0008).
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const { withUniwindConfig } = require("uniwind/metro");
const { bypassesUniwind } = require("./scripts/metro-react-native-passthrough");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getSentryExpoConfig(__dirname);

// Workspace packages must share the app's React and React Query instances (context identity).
const SINGLETONS = ["react", "@tanstack/react-query"];
// lib0 (Yjs) asks for isomorphic-webcrypto on native; serve a shim over expo-crypto instead.
const SHIMS = {
  "isomorphic-webcrypto/src/react-native": path.join(
    __dirname,
    "src",
    "build",
    "shims",
    "isomorphic-webcrypto.plugin.js",
  ),
};
// 4.22: every <Text> gets the layout's base direction in RTL (see src/build/shims/rtl-jsx-runtime.plugin.js).
const RTL_RUNTIMES = {
  "react/jsx-runtime": path.join(__dirname, "src", "build", "shims", "rtl-jsx-runtime.plugin.js"),
  "react/jsx-dev-runtime": path.join(
    __dirname,
    "src",
    "build",
    "shims",
    "rtl-jsx-dev-runtime.plugin.js",
  ),
};
// Structure Wave D: workspace packages resolve to src/ (cbc6fc6270:docs/plans/structure-v2.md).
config.resolver.unstable_conditionNames = [
  "academorix-source",
  ...(config.resolver.unstable_conditionNames ?? []),
];
const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    RTL_RUNTIMES[moduleName] &&
    !context.originModulePath.startsWith(path.join(__dirname, "src", "build", "shims"))
  ) {
    return { type: "sourceFile", filePath: RTL_RUNTIMES[moduleName] };
  }
  if (SHIMS[moduleName]) return { type: "sourceFile", filePath: SHIMS[moduleName] };
  const root = SINGLETONS.find((s) => moduleName === s || moduleName.startsWith(`${s}/`));
  if (root) {
    return context.resolveRequest(
      { ...context, originModulePath: path.join(__dirname, "package.json") },
      moduleName,
      platform,
    );
  }
  return upstreamResolve
    ? upstreamResolve(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

const uniwindConfig = withUniwindConfig(config, {
  cssEntryFile: "./src/styles/global.css",
  dtsFile: "./src/uniwind-types.d.ts",
});

// Web only: Uniwind Pro 1.7.0 redirects react-native-web's InputAccessoryView to a
// web component its build doesn't ship. Fall back to react-native-web's own (a no-op on web).
const uniwindResolve = uniwindConfig.resolver.resolveRequest;
const appResolve = config.resolver.resolveRequest;
uniwindConfig.resolver.resolveRequest = (context, moduleName, platform) => {
  // expo-asset needs React Native's own `AssetRegistry`, which Uniwind's re-export lacks
  // (metro-react-native-passthrough.js): without it no font loads on a native build.
  if (platform !== "web" && bypassesUniwind(moduleName, context.originModulePath))
    return appResolve(context, moduleName, platform);
  try {
    return uniwindResolve(context, moduleName, platform);
  } catch (error) {
    if (platform === "web" && moduleName.endsWith("InputAccessoryView")) {
      return {
        type: "sourceFile",
        filePath: require.resolve("react-native-web/dist/exports/InputAccessoryView/index.js", {
          paths: [__dirname],
        }),
      };
    }
    throw error;
  }
};

module.exports = uniwindConfig;
