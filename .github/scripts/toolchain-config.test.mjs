import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");
const workflows = readdirSync(root + ".github/workflows").filter((name) => name.endsWith(".yml"));
const PACKAGES = ["backend", "frontend", "e2e"];

const LIBRARY_READ_ENV = {
  LANGFUSE_BASE_URL: "@langfuse/otel",
  LANGFUSE_TRACING_ENVIRONMENT: "@langfuse/otel",
};

function dockerNodeVersion() {
  const match = /^FROM node:(\d+\.\d+\.\d+)-/m.exec(read("backend/Dockerfile"));
  assert.ok(match, "backend/Dockerfile starts from a versioned node image");
  return match[1];
}

function backendSourceEnvNames() {
  const names = new Set();
  const visit = (dir) => {
    for (const entry of readdirSync(root + dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
        for (const match of read(path).matchAll(/env\.([A-Z0-9_]+)/g)) names.add(match[1]);
      }
    }
  };
  visit("backend/src");
  return names;
}

function assertReadByBackend(name, source) {
  const library = LIBRARY_READ_ENV[name];
  if (library) {
    assert.ok(JSON.parse(read("backend/package.json")).dependencies[library], `${name} is read by ${library}, a backend dependency`);
    return;
  }
  assert.ok(backendSourceEnvNames().has(name), `${source} sets ${name}, which nothing in backend/src reads`);
}

test("every workflow sets up the Node version the backend image runs", () => {
  const expected = dockerNodeVersion();
  for (const name of workflows) {
    for (const match of read(`.github/workflows/${name}`).matchAll(/node-version: '([^']+)'/g)) {
      assert.equal(match[1], expected, `${name} uses Node ${match[1]}`);
    }
  }
});

test("every package pins the Node version the backend image runs", () => {
  const expected = dockerNodeVersion();
  for (const pkg of PACKAGES) {
    assert.equal(JSON.parse(read(`${pkg}/package.json`)).volta.node, expected, `${pkg}/package.json volta.node`);
  }
});

test("pull request CI checks formatting in the backend and the frontend", () => {
  const ci = read(".github/workflows/ci.yml");
  for (const job of ["frontend", "backend"]) {
    const start = ci.indexOf(`\n  ${job}:\n`);
    assert.notEqual(start, -1, `ci.yml has a ${job} job`);
    const next = ci.slice(start + 1).search(/\n  [a-z-]+:\n/);
    const body = next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next);
    assert.match(body, /run: npm run format:check/, `ci.yml ${job} job runs format:check`);
  }
});

test("e2e runs the emulators with the firebase-tools version the deploys use", () => {
  const deployed = new Set();
  for (const name of workflows) {
    for (const match of read(`.github/workflows/${name}`).matchAll(/firebase-tools@(\d+\.\d+\.\d+)/g)) deployed.add(match[1]);
  }
  assert.equal(deployed.size, 1, `deploys use one firebase-tools version, found ${[...deployed].join(", ")}`);
  assert.equal(JSON.parse(read("e2e/package.json")).devDependencies["firebase-tools"], [...deployed][0]);
});

test("every env var the Cloud Run deploy sets is read by the backend", () => {
  const match = /--set-env-vars "\^;\^([^"]+)"/.exec(read(".github/workflows/backend.yml"));
  assert.ok(match, "backend.yml sets Cloud Run env vars with the ;-separated form");
  for (const pair of match[1].split(";")) assertReadByBackend(pair.split("=")[0], "backend.yml");
});

test("every env var in backend/.env.example is read by the backend", () => {
  for (const line of read("backend/.env.example").split("\n")) {
    const match = /^([A-Z0-9_]+)=/.exec(line);
    if (match) assertReadByBackend(match[1], "backend/.env.example");
  }
});

test("macOS Finder files are ignored", () => {
  assert.ok(read(".gitignore").split("\n").includes(".DS_Store"));
});
