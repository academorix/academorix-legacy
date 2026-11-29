/**
 * EAS resource classes (ACA-2868). The academorix Expo account has no paid EAS plan, and EAS refuses a
 * build that asks for a paid-only class: "Large resource classes are only available for subscribers to
 * Production, Enterprise, or On-Demand plans". A `resourceClass` of `large` on the Android production
 * profile stopped the Play build (and staging build 42 failed the same way). Every profile and platform
 * must stay on the default class, so `resourceClass` is either absent, `default` or `medium`.
 * Pure: takes the parsed eas.json and returns one error string per offending key.
 */
export const FREE_RESOURCE_CLASSES = ["default", "medium"];

/** Keys of a build profile that may carry their own `resourceClass`. */
const PLATFORMS = ["android", "ios"];

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

function classError(path, value) {
  if (value === undefined) return [];
  if (typeof value === "string" && FREE_RESOURCE_CLASSES.includes(value)) return [];
  return [
    `eas.json ${path} is ${JSON.stringify(value)}: only ${FREE_RESOURCE_CLASSES.join(" or ")} (or no resourceClass) is free; remove the key`,
  ];
}

export function resourceClassErrors(easJson) {
  const profiles = isRecord(easJson) && isRecord(easJson.build) ? easJson.build : {};
  const errors = [];
  for (const [name, profile] of Object.entries(profiles)) {
    if (!isRecord(profile)) continue;
    errors.push(...classError(`build.${name}.resourceClass`, profile.resourceClass));
    for (const platform of PLATFORMS) {
      const section = profile[platform];
      if (isRecord(section))
        errors.push(
          ...classError(`build.${name}.${platform}.resourceClass`, section.resourceClass),
        );
    }
  }
  return errors;
}
