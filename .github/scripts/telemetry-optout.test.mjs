import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");

const OPT_OUT = { OPENUI_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1" };

function topLevelEnv(workflow) {
  const lines = workflow.split("\n");
  const start = lines.indexOf("env:");
  if (start === -1) return {};
  const env = {};
  for (const line of lines.slice(start + 1)) {
    const match = /^ {2}([A-Z_]+): '?([^']*)'?$/.exec(line);
    if (!match) break;
    env[match[1]] = match[2];
  }
  return env;
}

const backendInstallers = readdirSync(root + ".github/workflows")
  .filter((name) => name.endsWith(".yml"))
  .filter((name) => {
    const workflow = read(`.github/workflows/${name}`);
    return /working-directory: backend\n\s+run: npm ci/.test(workflow);
  });

test("the workflows that install backend packages are the expected ones", () => {
  assert.deepEqual(backendInstallers.sort(), ["backend.yml", "ci.yml"]);
});

for (const name of backendInstallers) {
  test(`${name} disables OpenUI telemetry for every job`, () => {
    const env = topLevelEnv(read(`.github/workflows/${name}`));
    for (const [key, value] of Object.entries(OPT_OUT)) assert.equal(env[key], value, key);
  });
}

test("every Dockerfile stage disables OpenUI telemetry before installing packages", () => {
  const stages = read("backend/Dockerfile").split(/^FROM /m).slice(1);
  assert.equal(stages.length, 2);
  for (const stage of stages) {
    const install = stage.indexOf("RUN npm ci");
    assert.ok(install > 0);
    const before = stage.slice(0, install);
    for (const [key, value] of Object.entries(OPT_OUT)) {
      assert.match(before, new RegExp(`^ENV .*\\b${key}=${value}\\b`, "m"), key);
    }
  }
});
