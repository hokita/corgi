import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");

const MODES = "openui,a2ui";

function dotenv(path) {
  return Object.fromEntries(
    read(path)
      .split("\n")
      .map((line) => /^([A-Z0-9_]+)=(.*)$/.exec(line))
      .filter(Boolean)
      .map((match) => [match[1], match[2]])
  );
}

function cloudRunEnv() {
  const match = /--set-env-vars "\^;\^([^"]+)"/.exec(read(".github/workflows/backend.yml"));
  assert.ok(match, "backend.yml sets Cloud Run env vars with the ;-separated form");
  return Object.fromEntries(match[1].split(";").map((pair) => pair.split("=")));
}

function frontendBuildEnv() {
  const workflow = read(".github/workflows/frontend.yml");
  const build = workflow.slice(workflow.indexOf("- name: Build"));
  const env = build.slice(build.indexOf("env:"), build.indexOf("run: npm run build"));
  return Object.fromEntries(
    [...env.matchAll(/^ {10}([A-Z0-9_]+): (.+)$/gm)].map((match) => [match[1], match[2]])
  );
}

test("production enables both output modes on the backend", () => {
  assert.equal(cloudRunEnv().GENUI_OUTPUT_MODES, MODES);
});

test("production builds the frontend with both output modes", () => {
  assert.equal(frontendBuildEnv().VITE_GENUI_OUTPUT_MODES, MODES);
});

test("the e2e environment runs the same modes as production", () => {
  assert.equal(dotenv("backend/.env.e2e").GENUI_OUTPUT_MODES, cloudRunEnv().GENUI_OUTPUT_MODES);
  assert.equal(
    dotenv("frontend/.env.e2e").VITE_GENUI_OUTPUT_MODES,
    frontendBuildEnv().VITE_GENUI_OUTPUT_MODES
  );
});

test("production runs OpenUI in library mode on both the backend and the frontend (decision 14)", () => {
  assert.equal(cloudRunEnv().GENUI_OPENUI_LIBRARY, "chat");
  assert.equal(frontendBuildEnv().VITE_GENUI_OPENUI_LIBRARY, "chat");
});

test("production runs A2UI with the basic catalog on both the backend and the frontend (decision 14)", () => {
  assert.equal(cloudRunEnv().GENUI_A2UI_CATALOG, "basic");
  assert.equal(frontendBuildEnv().VITE_GENUI_A2UI_CATALOG, "basic");
});

test("production keeps the settings the output modes depend on", () => {
  const env = cloudRunEnv();
  assert.equal(env.GENUI_PROTOCOL_V2, "true");
  assert.equal(env.AGENT_MAX_STEPS, "5");
  assert.equal(env.GENUI_UI_COMPONENTS, "table,chart,diagram,sequence,flashcards");
  assert.equal(env.GENUI_REASONING, "true");
});

function deployPaths(target) {
  const ci = read(".github/workflows/ci.yml");
  for (const match of ci.matchAll(/git diff --quiet "\$BASE" HEAD -- ([^;]+); then\n\s+echo "(\w+)=false"/g)) {
    if (match[2] === target) return match[1].trim().split(/\s+/);
  }
  throw new Error(`ci.yml has no changed-paths check for ${target}`);
}

test("changing a deploy workflow redeploys what it configures", () => {
  assert.ok(deployPaths("backend").includes(".github/workflows/backend.yml"));
  assert.ok(deployPaths("frontend").includes(".github/workflows/frontend.yml"));
  assert.ok(deployPaths("firestore").includes(".github/workflows/firestore-rules.yml"));
});
