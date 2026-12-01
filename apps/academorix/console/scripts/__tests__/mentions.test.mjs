// @ts-check
import { strict as assert } from "assert";
import {
  activeMention,
  applyMention,
  collectMentions,
} from "../../src/components/dashboard/care/mentions.ts";

function testActiveMention() {
  // Basic mention detection
  assert.deepStrictEqual(activeMention("Hello @omar", 10), { query: "omar", start: 6 });
  assert.deepStrictEqual(activeMention("@fatima", 7), { query: "fatima", start: 0 });

  // No mention before caret
  assert.strictEqual(activeMention("Hello world", 5), null);

  // Not a mention if @ is inside email (not preceded by whitespace)
  assert.strictEqual(activeMention("test@example.com", 10), null);

  // Whitespace stops the token
  assert.deepStrictEqual(activeMention("Hi @ahmed how are you", 9), { query: "ahmed", start: 3 });

  // Arabic names
  assert.deepStrictEqual(activeMention("مرحبا @محمد", 10), { query: "محمد", start: 6 });

  // Multiple tokens: only the one before the caret
  assert.deepStrictEqual(activeMention("@alice @bob", 10), { query: "bob", start: 7 });

  console.log("testActiveMention passed");
}

function testApplyMention() {
  const result = applyMention("Hello @om", 6, 9, { userId: "u1", name: "Omar" });
  assert.strictEqual(result.text, "Hello @Omar ");
  assert.strictEqual(result.caret, 12);

  const result2 = applyMention("@fat", 0, 4, { userId: "u2", name: "Fatima" });
  assert.strictEqual(result2.text, "@Fatima ");
  assert.strictEqual(result2.caret, 8);

  console.log("testApplyMention passed");
}

function testCollectMentions() {
  const members = [
    { userId: "u1", name: "Omar" },
    { userId: "u2", name: "Fatima" },
    { userId: "u3", name: "Ahmed" },
  ];

  // Basic collection
  const found1 = collectMentions("Hello @omar and @fatima", members);
  assert.deepStrictEqual(found1.sort(), ["u1", "u2"].sort());

  // Case-insensitive
  const found2 = collectMentions("Hello @OMAR and @FATIMA", members);
  assert.deepStrictEqual(found2.sort(), ["u1", "u2"].sort());

  // Arabic names
  const arabicMembers = [
    { userId: "u1", name: "محمد" },
    { userId: "u2", name: "فاطمة" },
  ];
  const found3 = collectMentions("مرحبا @محمد", arabicMembers);
  assert.deepStrictEqual(found3, ["u1"]);

  // Exclude sender
  const found4 = collectMentions("@omar @fatima", members, "u1");
  assert.deepStrictEqual(found4, ["u2"]);

  // Not an email
  const found5 = collectMentions("test@example.com", members);
  assert.deepStrictEqual(found5, []);

  // De-duplicated
  const found6 = collectMentions("@omar @omar again", members);
  assert.deepStrictEqual(found6, ["u1"]);

  console.log("testCollectMentions passed");
}

// Run tests
testActiveMention();
testApplyMention();
testCollectMentions();
console.log("All tests passed");
