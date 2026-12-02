// Learn more https://docs.expo.dev/guides/customizing-metro
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");
const { bypassesUniwind } = require("./scripts/metro-react-native-passthrough");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Workspace packages must share the app's React and React Query (context identity).
const SINGLETONS = ["react", "@tanstack/react-query"];
// Workspace packages resolve to their src/ through the `academorix-source` condition.
config.resolver.unstable_conditionNames = [
  "academorix-source",
  ...(config.resolver.unstable_conditionNames ?? []),
];
const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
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

// expo-asset needs React Native's own `AssetRegistry`, which Uniwind's re-export lacks: without it
// no font loads on a native build (the phone app's fix, copied from apps/academorix/mobile).
const uniwindResolve = uniwindConfig.resolver.resolveRequest;
const appResolve = config.resolver.resolveRequest;
uniwindConfig.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform !== "web" && bypassesUniwind(moduleName, context.originModulePath))
    return appResolve(context, moduleName, platform);
  return uniwindResolve(context, moduleName, platform);
};

module.exports = uniwindConfig;
