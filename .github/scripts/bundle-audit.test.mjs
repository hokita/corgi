import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { auditBundle } from "./bundle-audit.mjs";

const planted = fileURLToPath(new URL("fixtures/bundle-planted", import.meta.url));

test("the audit finds telemetry and math planted in a nested chunk folder", () => {
  const found = auditBundle(planted);
  assert.deepEqual(found.telemetry, ["assets/openui/deep/chunk-b.js"]);
  assert.deepEqual(found.mathCode, ["assets/openui/deep/math-c.js"]);
  assert.deepEqual(found.mathFiles, ["assets/openui/deep/katex-d.css"]);
});

test("the audit reads every emitted file, at any depth", () => {
  assert.deepEqual(auditBundle(planted).files.sort(), [
    "assets/index-a.js",
    "assets/openui/deep/chunk-b.js",
    "assets/openui/deep/katex-d.css",
    "assets/openui/deep/math-c.js",
    "index.html",
  ]);
});
