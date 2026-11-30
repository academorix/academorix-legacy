/*
 * The console never highlights code. HeroUI Pro's ChatTool (the assistant's "What I can do"
 * cards) imports its CodeBlock, and CodeBlock imports `codeToTokens` from the optional
 * `shiki` peer: hundreds of grammar and theme chunks (~15 MB) that would all land in the
 * PWA precache for a code view the console never renders. vite.config.ts aliases `shiki`
 * to this module; CodeBlock catches the rejection and shows plain text. Install `shiki` and
 * drop the alias if a page ever needs real highlighting.
 */
export function codeToTokens(): Promise<never> {
  return Promise.reject(new Error("Syntax highlighting is not bundled in the console"));
}
