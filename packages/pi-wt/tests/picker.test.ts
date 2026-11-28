import assert from "node:assert/strict";
import test from "node:test";
import { currentToken, replaceToken } from "../extensions/ui/centered-picker.ts";

const editor = (text: string) => {
  let value = text;
  return { getText: () => value, setText: (next: string) => { value = next; }, result: () => value };
};

test("currentToken detects slash commands and at-mentions at the cursor", () => {
  assert.deepEqual(currentToken(editor("/")), { trigger: "/", query: "" });
  assert.deepEqual(currentToken(editor("/bt")), { trigger: "/", query: "bt" });
  assert.deepEqual(currentToken(editor("hello")), undefined);
  assert.deepEqual(currentToken(editor("/bt run")), undefined);
  assert.deepEqual(currentToken(editor("@src/in")), { trigger: "@", query: "src/in" });
  assert.deepEqual(currentToken(editor("see @a/b for details")), undefined);
});

test("replaceToken swaps the trigger token for the picked value", () => {
  const slash = editor("/bt");
  replaceToken(slash, "/btw ", "/");
  assert.equal(slash.result(), "/btw ");

  const at = editor("check @src/in");
  replaceToken(at, "@src/index.ts ", "@");
  assert.equal(at.result(), "check @src/index.ts ");
});
