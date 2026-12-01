import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Load the Apps Script file into a sandbox to test its pure helpers.
const ctx = {};
vm.runInNewContext(readFileSync(new URL("./apps-script/Code.gs", import.meta.url), "utf8"), ctx);

test("row_ stores user strings as text so Sheets cannot turn them into formulas or numbers", () => {
  const now = new Date(0);
  const row = ctx.row_(
    { nickname: " 007 ", guessed_menu: "=1+1", guess_correct: true, ordered_menu: "1/2" },
    now,
  );
  assert.deepEqual(Array.from(row), [now, "'007", "'=1+1", true, "'1/2"]);
});

test("row_ leaves guessed_menu and guess_correct blank for a first-time user", () => {
  const now = new Date(0);
  const row = ctx.row_({ nickname: "Mint", guessed_menu: "", guess_correct: "", ordered_menu: "Thai Tea" }, now);
  assert.deepEqual(Array.from(row), [now, "'mint", "", "", "'Thai Tea"]);
});
