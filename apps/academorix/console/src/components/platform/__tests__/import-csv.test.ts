import assert from "node:assert/strict";
import { test } from "node:test";

import { normaliseDelimited } from "../import-csv";

test("a tab-separated paste from Excel becomes comma CSV", () => {
  const out = normaliseDelimited("first_name\tlast_name\tteam\nAmal\tHaddad\tU12 Boys\n");
  assert.equal(out, "first_name,last_name,team\r\nAmal,Haddad,U12 Boys");
});

test("a semicolon file becomes comma CSV", () => {
  const out = normaliseDelimited("name;age_group\r\nU12 Boys;U12\r\n");
  assert.equal(out, "name,age_group\r\nU12 Boys,U12");
});

test("a quoted cell holding the delimiter or a comma stays one cell", () => {
  const out = normaliseDelimited('name;note\n"Reds; A";"one, two"\n');
  assert.equal(out, 'name,note\r\nReds; A,"one, two"');
});

test("a quoted cell with a line break and a doubled quote survives", () => {
  const out = normaliseDelimited('name\tnote\nA\t"line one\nline ""two"""\n');
  assert.equal(out, 'name,note\r\nA,"line one\nline ""two"""');
});

test("CRLF line ends are read", () => {
  assert.equal(normaliseDelimited("a\tb\r\n1\t2\r\n"), "a,b\r\n1,2");
});

test("a byte order mark is dropped", () => {
  assert.equal(normaliseDelimited("\uFEFFa,b\n1,2"), "a,b\n1,2");
  assert.equal(normaliseDelimited("\uFEFFa;b\n1;2"), "a,b\r\n1,2");
});

test("a comma file and a single-column file stay as they are", () => {
  const comma = "a,b\n1,2\n";
  assert.equal(normaliseDelimited(comma), comma);
  const single = "email\none@example.com\n";
  assert.equal(normaliseDelimited(single), single);
});

test("the header line decides: commas inside later cells do not flip a tab file", () => {
  const out = normaliseDelimited("name\taddress\nAmal\t12 Main St, Dubai\n");
  assert.equal(out, 'name,address\r\nAmal,"12 Main St, Dubai"');
});

test("empty cells and blank lines", () => {
  assert.equal(normaliseDelimited("a\tb\tc\n\n1\t\t3\n"), "a,b,c\r\n1,,3");
});
