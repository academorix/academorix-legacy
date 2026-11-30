/**
 * Tests for board export utilities.
 * Run with: node apps/academorix/console/scripts/__tests__/studio-export.test.mjs
 */
import { strict as assert } from "assert";
import { safeName, svgDocument } from "../../src/components/studio/export.ts";

// safeName tests
console.log("Testing safeName...");

// Spaces become hyphens
assert.equal(safeName("My Board Title"), "my-board-title", "spaces become hyphens");

// Symbols are removed
assert.equal(safeName("Board/Title:test*bad"), "boardtitletestbad", "symbols are removed");

// Empty becomes "board"
assert.equal(safeName(""), "board", "empty becomes board");

// Mixed case
assert.equal(safeName("My BOARD 2024"), "my-board-2024", "mixed case normalized");

console.log("✓ safeName tests passed\n");

// svgDocument tests
console.log("Testing svgDocument...");

const svgWithoutNs = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>';
const svgWithNs =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>';

// XML declaration is prepended
const result1 = svgDocument(svgWithoutNs, "Test Board");
assert.ok(
  result1.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n'),
  "XML declaration prepended",
);

// Namespace added once (not twice)
const result2 = svgDocument(svgWithNs, "Test Board");
assert.ok(result2.includes('xmlns="http://www.w3.org/2000/svg"'), "namespace present");
const nsCount = (result2.match(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g) || []).length;
assert.equal(nsCount, 1, "namespace appears exactly once");

// Title inserted as first child
const result3 = svgDocument(svgWithoutNs, "My Board");
assert.ok(result3.includes("<title>My Board</title>"), "title inserted");
const titleMatch = result3.match(/<svg[^>]*>(.+?)<circle/);
assert.ok(titleMatch && titleMatch[1]?.includes("<title>"), "title is first child");

// Title escaping: <
const result4 = svgDocument(svgWithoutNs, "Board <test>");
assert.ok(result4.includes("<title>Board &lt;test&gt;</title>"), "< escaped in title");

// Title escaping: &
const result5 = svgDocument(svgWithoutNs, "Board & test");
assert.ok(result5.includes("<title>Board &amp; test</title>"), "& escaped in title");

// Title escaping: quotes
const result6 = svgDocument(svgWithoutNs, 'Board "test"');
assert.ok(result6.includes("<title>Board &quot;test&quot;</title>"), '" escaped in title');

const result7 = svgDocument(svgWithoutNs, "Board 'test'");
assert.ok(result7.includes("<title>Board &#39;test&#39;</title>"), "' escaped in title");

console.log("✓ svgDocument tests passed\n");

console.log("All tests passed! ✓");
