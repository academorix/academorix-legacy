import assert from "node:assert/strict";
import { test } from "node:test";

import { csvCell, toCsv } from "./csv.ts";

test("a cell that could be read as a formula gets a leading quote", () => {
  for (const bad of ["=1+1", "+5", "-3", "@sum", "\tx", "\rx"])
    assert.ok(csvCell(bad).replace(/^"/, "").startsWith("'"), bad);
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell("12"), "12");
});

test("a cell with a comma, a quote or a line break is quoted and its quotes doubled", () => {
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("a\nb"), '"a\nb"');
});

test("a file has a byte-order mark, a heading, CRLF rows and a last line break", () => {
  const text = toCsv(
    ["Name", "When"],
    [
      ["Ali", "9 Nov"],
      ["Sara, B", "10 Nov"],
    ],
  );
  assert.equal(text, '﻿Name,When\r\nAli,9 Nov\r\n"Sara, B",10 Nov\r\n');
  assert.equal(toCsv(["A"], []), "﻿A\r\n");
});
