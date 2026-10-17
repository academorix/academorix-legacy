import { type ConfigPlugin, withAndroidManifest, withInfoPlist } from "expo/config-plugins";

/** Lets the app ask "is the UAE PASS app installed?" (BL 16.5): iOS URL schemes + Android package visibility. */
export const UAE_PASS_IOS_SCHEMES = ["uaepass", "uaepassstg"];
export const UAE_PASS_ANDROID_PACKAGES = ["ae.uaepass.mainapp", "ae.uaepass.mainapp.stg"];

const withUaePass: ConfigPlugin = (config) => {
  config = withInfoPlist(config, (c) => {
    const have = c.modResults.LSApplicationQueriesSchemes ?? [];
    c.modResults.LSApplicationQueriesSchemes = [...new Set([...have, ...UAE_PASS_IOS_SCHEMES])];
    return c;
  });
  return withAndroidManifest(config, (c) => {
    const m = c.modResults.manifest;
    const queries = (m.queries ??= [{}]);
    const q = queries[0] as { package?: { $: { "android:name": string } }[] };
    const pkgs = (q.package ??= []);
    for (const name of UAE_PASS_ANDROID_PACKAGES)
      if (!pkgs.some((p) => p.$["android:name"] === name))
        pkgs.push({ $: { "android:name": name } });
    return c;
  });
};

export default withUaePass;
