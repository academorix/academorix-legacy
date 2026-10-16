/*
 * Template variable helpers. Variables in template text are {{name}} tokens.
 * Pure functions tested in scripts/template-variables.test.mjs.
 */

/**
 * Insert a variable at the cursor position.
 * Returns {text, caret} where caret is the new cursor position after the inserted text.
 */
export function insertVariable(
  text: string,
  caret: number,
  name: string,
): { text: string; caret: number } {
  const before = text.slice(0, Math.max(0, caret));
  const after = text.slice(Math.max(0, caret));
  const insertion = `{{${name}}}`;
  return {
    text: before + insertion + after,
    caret: before.length + insertion.length,
  };
}

const VAR_PATTERN = /\{\{([a-zA-Z_][a-zA-Z0-9_]*)\}\}/g;

/**
 * Extract all variable names from a template string.
 * Returns unique names in order of first appearance.
 */
export function variablesIn(text: string): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  let match: RegExpExecArray | null;
  VAR_PATTERN.lastIndex = 0;
  while ((match = VAR_PATTERN.exec(text)) !== null) {
    const name = match[1]!;
    if (!seen.has(name)) {
      seen.add(name);
      order.push(name);
    }
  }
  return order;
}
