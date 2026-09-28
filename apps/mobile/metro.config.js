// Learn more https://docs.expo.io/guides/customizing-metro
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Workspace packages must share the app's React and React Query instances (context identity).
const SINGLETONS = ["react", "@tanstack/react-query"];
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
  cssEntryFile: "./global.css",
  dtsFile: "./uniwind-types.d.ts",
});

// Web only: Uniwind Pro 1.7.0 redirects react-native-web's InputAccessoryView to a
// web component its build doesn't ship. Fall back to react-native-web's own (a no-op on web).
const uniwindResolve = uniwindConfig.resolver.resolveRequest;
uniwindConfig.resolver.resolveRequest = (context, moduleName, platform) => {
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
