import { describe, expect, it } from "vitest";

import {
  EDITOR_PANELS_MAX_CHARS,
  editorPanelsError,
  parseEditorPanels,
  stringifyEditorPanels,
} from "../site-editor-panels";

describe("the editor's remembered panels (website.editor.panels)", () => {
  it("accepts nothing yet, and a well-formed choice", () => {
    expect(editorPanelsError("")).toBeNull();
    expect(editorPanelsError("{}")).toBeNull();
    expect(
      editorPanelsError(
        JSON.stringify({ rail: false, start: true, end: false, startWidth: 320, endWidth: 360 }),
      ),
    ).toBeNull();
  });

  it("refuses text that is not JSON, not an object, too long, or has other fields or wrong types", () => {
    expect(editorPanelsError("nope")).toMatch(/JSON/);
    expect(editorPanelsError("[]")).toMatch(/object/);
    expect(editorPanelsError("5")).toMatch(/object/);
    expect(editorPanelsError(5)).toMatch(/JSON text/);
    expect(editorPanelsError(JSON.stringify({ rail: "yes" }))).toMatch(/true or false/);
    expect(editorPanelsError(JSON.stringify({ theme: "dark" }))).toMatch(/no field theme/);
    expect(editorPanelsError(JSON.stringify({ startWidth: 10 }))).toMatch(/width/);
    expect(editorPanelsError(JSON.stringify({ endWidth: 5000 }))).toMatch(/width/);
    expect(editorPanelsError(JSON.stringify({ endWidth: "360" }))).toMatch(/width/);
    const long = JSON.stringify({ rail: true, pad: "x".repeat(EDITOR_PANELS_MAX_CHARS) });
    expect(editorPanelsError(long)).toMatch(/at most 400/);
  });

  it("reads a stored value back, and falls back to nothing for a bad one", () => {
    const text = stringifyEditorPanels({ rail: true, startWidth: 300.4, end: false });
    expect(text.length).toBeLessThanOrEqual(EDITOR_PANELS_MAX_CHARS);
    expect(parseEditorPanels(text)).toEqual({ rail: true, startWidth: 300, end: false });
    expect(parseEditorPanels("")).toEqual({});
    expect(parseEditorPanels("{broken")).toEqual({});
    expect(parseEditorPanels(null)).toEqual({});
  });
});
