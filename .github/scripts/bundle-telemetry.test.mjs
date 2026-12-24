import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { auditBundle } from "./bundle-audit.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dist = process.env.FRONTEND_DIST ?? root + "frontend/dist";
const built = existsSync(dist + "/index.html");

const assets = built ? readdirSync(dist + "/assets") : [];
const read = (path) => readFileSync(`${dist}/${path}`, "utf8");
const scripts = assets.filter((name) => name.endsWith(".js"));


function entryChunk() {
  const match = /<script type="module"[^>]* src="\/assets\/([^"]+\.js)"/.exec(read("index.html"));
  assert.ok(match, "index.html loads one module entry chunk");
  return match[1];
}

function precached() {
  return [...read("sw.js").matchAll(/"url":"([^"]+)"/g)].map((match) => match[1]);
}

const options = {
  skip: built ? false : "build the frontend first (npm run build in frontend)",
};

test("the frontend bundle sends no OpenUI telemetry", options, () => {
  assert.deepEqual(auditBundle(dist).telemetry, []);
});

test("the frontend bundle has no math renderer", options, () => {
  const found = auditBundle(dist);
  assert.deepEqual(found.mathFiles, []);
  assert.deepEqual(found.mathCode, []);
});

test("the app entry chunk has no OpenUI code", options, () => {
  const entry = read(`assets/${entryChunk()}`);
  assert.ok(!/\[openui\]/.test(entry), "the entry chunk has react-lang code");
  assert.ok(!/openui-markdown-renderer/.test(entry), "the entry chunk has react-ui code");
});

test("OpenUI chunks are built under assets/openui", options, () => {
  const openui = readdirSync(dist + "/assets/openui");
  assert.ok(
    openui.some((name) => /^OpenUiProgram-.+\.js$/.test(name)),
    "the renderer chunk",
  );
  assert.ok(
    openui.some((name) => /^OpenUiProgram-.+\.css$/.test(name)),
    "the renderer styles",
  );
  assert.ok(openui.length > 100, "the icon chunks");
  assert.deepEqual(
    scripts.filter((name) => name.startsWith("OpenUiProgram")),
    [],
    "no OpenUI chunk outside assets/openui",
  );
});

test("the offline precache leaves out the OpenUI chunks", options, () => {
  const urls = precached();
  assert.ok(urls.includes("index.html"), "the app shell is precached");
  assert.ok(urls.includes(`assets/${entryChunk()}`), "the entry chunk is precached");
  assert.deepEqual(
    urls.filter((url) => url.startsWith("assets/openui/")),
    [],
  );
});

test("the app entry chunk has no A2UI code", options, () => {
  const entry = read(`assets/${entryChunk()}`);
  assert.ok(
    !/does not match message protocol version/.test(entry),
    "the entry chunk has web_core code",
  );
});

test("A2UI chunks are built under assets/a2ui", options, () => {
  const a2ui = readdirSync(dist + "/assets/a2ui");
  assert.ok(
    a2ui.some((name) => /^A2uiSurfaceView-.+\.js$/.test(name)),
    "the renderer chunk",
  );
  assert.deepEqual(
    scripts.filter((name) => name.startsWith("A2uiSurfaceView")),
    [],
    "no A2UI chunk outside assets/a2ui",
  );
  assert.deepEqual(
    scripts.filter((name) => /does not match message protocol version/.test(read(`assets/${name}`))),
    [],
    "no web_core code outside assets/a2ui",
  );
});

test("the offline precache leaves out the A2UI chunks", options, () => {
  assert.deepEqual(
    precached().filter((url) => url.startsWith("assets/a2ui/")),
    [],
  );
});

test("a required bundle check fails when there is no build", () => {
  assert.equal(process.env.BUNDLE_CHECK_REQUIRED === "1" && !built, false, `no build in ${dist}`);
});
