import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path, "utf8");
const metricsDir = "docs/monitoring/genui-metrics/";
const metrics = () =>
  readdirSync(root + metricsDir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => ({ file, ...JSON.parse(read(metricsDir + file)) }));
const metric = (name) => metrics().find((m) => m.name === name);
const dashboard = () => JSON.parse(read("docs/monitoring/genui-dashboard.json"));
const script = "scripts/genui-metrics.sh";

function run(...args) {
  return spawnSync("bash", [root + script, ...args], {
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin" },
  });
}

test("defines the five genui log-based metrics", () => {
  assert.deepEqual(metrics().map((m) => m.name).sort(), [
    "genui_block_failures",
    "genui_blocks",
    "genui_component_failures",
    "genui_fallbacks",
    "genui_turns",
  ]);
});

test("each metric file is named after its metric", () => {
  for (const m of metrics()) assert.equal(m.file, `${m.name}.json`);
});

test("every metric reads only the backend service's logs", () => {
  for (const m of metrics()) {
    assert.match(m.filter, /resource\.type="cloud_run_revision"/, m.name);
    assert.match(m.filter, /resource\.labels\.service_name="SERVICE_NAME"/, m.name);
  }
});

test("genui_turns counts turns by effective and requested mode", () => {
  const m = metric("genui_turns");
  assert.match(m.filter, /jsonPayload\.event="genui\.turn"/);
  assert.equal(m.metricDescriptor.valueType, "INT64");
  assert.deepEqual(m.labelExtractors, {
    mode: "EXTRACT(jsonPayload.effectiveMode)",
    requested_mode: "EXTRACT(jsonPayload.requestedMode)",
  });
});

for (const [name, field] of [
  ["genui_blocks", "blocks"],
  ["genui_fallbacks", "fallbacks"],
]) {
  test(`${name} is a distribution of ${field} per turn by mode`, () => {
    const m = metric(name);
    assert.match(m.filter, /jsonPayload\.event="genui\.turn"/);
    assert.equal(m.metricDescriptor.valueType, "DISTRIBUTION");
    assert.equal(m.valueExtractor, `EXTRACT(jsonPayload.${field})`);
    assert.deepEqual(m.labelExtractors, { mode: "EXTRACT(jsonPayload.effectiveMode)" });
  });
}

test("genui_block_failures counts failure lines by mode and code, leaving out components that failed inside a shown block", () => {
  const m = metric("genui_block_failures");
  assert.match(m.filter, /jsonPayload\.event="genui\.block_failure"/);
  assert.match(m.filter, /AND jsonPayload\.code!="component_invalid"/);
  assert.deepEqual(m.labelExtractors, {
    mode: "EXTRACT(jsonPayload.mode)",
    code: "EXTRACT(jsonPayload.code)",
  });
});

test("genui_component_failures counts components that failed inside a shown block, by mode and component", () => {
  const m = metric("genui_component_failures");
  assert.match(m.filter, /jsonPayload\.event="genui\.block_failure"/);
  assert.match(m.filter, /AND jsonPayload\.code="component_invalid"/);
  assert.equal(m.metricDescriptor.valueType, "INT64");
  assert.deepEqual(m.labelExtractors, {
    mode: "EXTRACT(jsonPayload.mode)",
    component: "EXTRACT(jsonPayload.component)",
  });
});

test("every extracted label is declared on the metric", () => {
  for (const m of metrics()) {
    assert.deepEqual(
      m.metricDescriptor.labels.map((l) => l.key).sort(),
      Object.keys(m.labelExtractors).sort(),
      m.name
    );
  }
});

test("the dashboard charts the fallback rate per mode from the two distributions", () => {
  const queries = JSON.stringify(dashboard());
  assert.match(queries, /logging_googleapis_com:user_genui_fallbacks_sum/);
  assert.match(queries, /logging_googleapis_com:user_genui_blocks_sum/);
  assert.match(queries, /logging_googleapis_com:user_genui_block_failures/);
  assert.match(queries, /logging_googleapis_com:user_genui_turns/);
  assert.match(queries, /logging_googleapis_com:user_genui_component_failures/);
});

test("the script refuses to run without --project", () => {
  const result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--project/);
});

test("the script rejects an unknown argument", () => {
  const result = run("--project", "p", "--bogus");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--bogus/);
});

test("a dry run lists every metric for the given service without calling gcloud", () => {
  const result = run("--project", "demo-project", "--service", "svc", "--dry-run");
  assert.equal(result.status, 0, result.stderr);
  for (const name of [
    "genui_turns",
    "genui_blocks",
    "genui_fallbacks",
    "genui_block_failures",
    "genui_component_failures",
  ]) {
    assert.match(result.stdout, new RegExp(`${name}\\b`));
  }
  assert.match(result.stdout, /resource\.labels\.service_name=\\?"svc\\?"/);
  assert.doesNotMatch(result.stdout, /SERVICE_NAME/);
  assert.match(result.stdout, /--project=demo-project/);
});

test("the script rejects a service name Cloud Run would not accept", () => {
  const result = run("--project", "p", "--service", 'svc" OR true', "--dry-run");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--service/);
});
