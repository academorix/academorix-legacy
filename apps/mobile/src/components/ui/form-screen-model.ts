/*
 * The pure rules of `FormScreen` (src/components/ui/form-screen.tsx), kept out of the component so they are
 * tested without rendering. No React, no native imports (the platform arrives as a plain string).
 *
 * A form screen is the frame around a form: a `KeyboardAvoidingView` that pads on iOS, a vertical
 * `ScrollView` that keeps taps while the keyboard is up, an optional tone glow at the top and, for a
 * sheet, a header above and an action area pinned below. The rules here decide the iOS-only keyboard
 * behaviour, the classes of the shell and the content, and the props of the glow. What the form says,
 * validates and submits stays with the screen.
 */

/** The content classes every form screen shares today: a 20 gap, 20 sides, 40 below, 24 above. */
export const FORM_CONTENT_CLASS = "gap-5 px-5 pb-10 pt-6";

/**
 * Which body holds the form:
 *   `scroll`  a plain `ScrollView` (the form routes and sheets, most of them);
 *   `screen`  the kit `Screen` (large-title friendly, its own content classes, pull to refresh built in).
 */
export type FormBody = "scroll" | "screen";

/** The body a form gets when the screen does not pick one: the plain scroll view. */
export const formBody = (body?: FormBody): FormBody => body ?? "scroll";

/** The keyboard behaviour: padding on iOS, nothing on Android (the system resizes the window). */
export const formKeyboardBehavior = (os: string): "padding" | undefined =>
  os === "ios" ? "padding" : undefined;

/**
 * The vertical offset of the keyboard view. Not given, it is left out (the view's own default of 0);
 * given, it counts on iOS only and is 0 on every other platform (a header taller than the form's top).
 */
export function formKeyboardOffset(os: string, offset?: number): number | undefined {
  if (offset === undefined) return undefined;
  return os === "ios" ? offset : 0;
}

/** The classes of the keyboard view: fills the screen, and paints the background when asked. */
export const formShellClass = (background = false): string =>
  background ? "flex-1 bg-background" : "flex-1";

/**
 * The classes of the content. A `scroll` body takes the screen's own classes whole (default
 * `FORM_CONTENT_CLASS`); a `screen` body is drawn by `Screen`, which owns its base classes, so only
 * the extras come back (appended to its content container).
 */
export function formContentClass(body: FormBody, contentClassName?: string): string {
  if (body === "screen") return contentClassName ?? "";
  return contentClassName ?? FORM_CONTENT_CLASS;
}

/** What a screen can pass for the glow: on / off, or its height, programme tone and selector. */
export type FormGlowInput =
  | boolean
  | {
      height?: number | undefined;
      programme?: string | null | undefined;
      testID?: string | undefined;
    }
  | undefined;

export type FormGlowProps = {
  height?: number;
  programme?: string | null;
  testID?: string;
};

/**
 * The props of the `ToneGlow`, or `null` when there is none. `true` is the glow with its own defaults
 * (the accent, 280 high); an object passes only the fields it has, so nothing is set that was not
 * given.
 */
export function formGlowProps(glow: FormGlowInput): FormGlowProps | null {
  if (!glow) return null;
  if (glow === true) return {};
  const props: FormGlowProps = {};
  if (glow.height !== undefined) props.height = glow.height;
  if (glow.programme !== undefined) props.programme = glow.programme;
  if (glow.testID !== undefined) props.testID = glow.testID;
  return props;
}

/** The header title: set only when it has words (an empty string leaves the header alone). */
export const formHeaderTitle = (headerTitle?: string): string | undefined =>
  headerTitle ? headerTitle : undefined;

/**
 * Whether the pull-to-refresh spinner shows: a screen that owns its own state (`refreshing`) wins,
 * otherwise the spinner follows the pull while its promise is pending.
 */
export const formIsRefreshing = (controlled: boolean | undefined, pulling: boolean): boolean =>
  controlled ?? pulling;
