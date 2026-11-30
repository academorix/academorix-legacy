// Types only: Vite's `?raw` imports (a file's text), which the tests use to read the posthog-js
// build the console loads.
declare module "*?raw" {
  const text: string;
  export default text;
}
