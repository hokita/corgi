import { readFileSync, readdirSync } from "node:fs";

export const TELEMETRY = [/posthog/i, /openui\.com\/telemetry/i, /captureUrl/];
export const MATH_CODE = [/katex/i];

function emitted(dist) {
  return readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.slice(dist.length + 1));
}

export function auditBundle(dist) {
  const files = emitted(dist);
  const read = (path) => readFileSync(`${dist}/${path}`, "utf8");
  const code = files.filter((path) => /\.(js|mjs|css|html)$/.test(path));
  return {
    files,
    telemetry: code.filter((path) => TELEMETRY.some((pattern) => pattern.test(read(path)))),
    mathFiles: files.filter((path) => /katex/i.test(path.split("/").pop())),
    mathCode: code
      .filter((path) => /\.(js|mjs)$/.test(path))
      .filter((path) => MATH_CODE.some((pattern) => pattern.test(read(path)))),
  };
}
