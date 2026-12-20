# Deploy-time SBOM for the nightly deployed-image scan — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop the nightly audit from pulling the deployed backend image out of Artifact Registry to GitHub runners. Instead, scan a CycloneDX SBOM of the exact deployed image, recorded at deploy time.

**Architecture:**
- **Deploy:** the deploy workflow builds with push and load. It checks that the loaded image is the pushed image manifest, then generates a Trivy CycloneDX SBOM from the local image and attaches it to the pushed image-manifest digest with ORAS. A failed attach only warns.
- **Nightly scan:** the nightly job resolves the serving digest, downloads the SBOM attachment, and runs `trivy sbom` with the same severity and exit-code policy as today. When no attachment exists, it restores an SBOM from `actions/cache` keyed by digest. When the cache misses too, it pulls the image once, generates the SBOM, and saves it to the cache.
- **Node check:** the nightly Node-runtime check reads `NODE_VERSION` from the image config instead of pulling.

**Tech Stack:** GitHub Actions, bash, Node 26 (`node:test`), Trivy 0.76.2 (existing image digest), ORAS 1.4.0, docker buildx.

**Spec:** cost-cleanup plan option A (orchestrator `/tmp/gcp-cost-cleanup/plan.html`, section "A. Stop the nightly egress"); evidence in `/tmp/gcp-cost-cleanup/REPORT.md`.

## Global Constraints

- No code comments, no lint suppression.
- Every new action pinned by full commit SHA; every new tool pinned by version and sha256.
- Trivy stays `aquasec/trivy:0.76.2@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb`.
- ORAS `1.4.0`, `oras_1.4.0_linux_amd64.tar.gz` sha256 `d8e1dce2fd8ce996f1d901845b688eb0cf505a6082897606f053825bb47935d1`.
- `actions/cache/restore` and `actions/cache/save` at `55cc8345863c7cc4c66a329aec7e433d2d1c52a9` (v6.1.0).
- SBOM artifact type `application/vnd.cyclonedx+json`, file name `sbom.cdx.json`.
- Scan policy unchanged: `--scanners vuln --severity HIGH,CRITICAL --exit-code 1`.
- No GCP setting or IAM changes. Deploy must still succeed if the SBOM step fails, with a `::warning::`.
- The logic lives in two small script files so it can be copied to hamster, owlet and eagle.

## Review Focus

- **Serving image deployed before this change (no attachment):** expect a fallback pull once, then cache hits on later nights. Covered by the e2e "missing SBOM" case.
- **Registry returns several CycloneDX referrers (redeploy of the same digest):** expect the newest by `org.opencontainers.image.created`. Covered by a unit test.
- **Pushed digest is an index (provenance on) vs an image manifest:** expect the image-manifest digest that Cloud Run records either way. Covered by a unit test.
- **Loaded local image differs from the pushed manifest:** expect no attachment and a warning, never an SBOM of the wrong image. Covered by a unit test of the check.
- **`oras discover` errors (auth, unsupported referrers):** expect the fallback path with a warning, not a silently passing scan. Covered by the e2e case against an image without attachment and by the script's exit handling.

---

### Task 1: SBOM helper module

**Files:**
- Create: `.github/scripts/deployed-sbom.mjs`
- Test: `.github/scripts/deployed-sbom.test.mjs`

**Interfaces:**
- Produces (exports):
  - `imageManifestDigest(raw: object, digest: string): string`. For an OCI index or Docker manifest list, it returns the `linux/amd64` entry's digest and throws `no linux/amd64 manifest in <digest>` if there is none. For an image manifest, it returns `digest`.
  - `assertSameImage(manifest: object, localImageId: string): void`. It throws unless `localImageId === manifest.config.digest`.
  - `latestCycloneDxReferrer(discover: object): string | null`. It reads `discover.referrers`, keeps `artifactType === "application/vnd.cyclonedx+json"`, and returns the digest of the newest by `annotations["org.opencontainers.image.created"]`.
  - `nodeVersionFromEnv(env: string[]): string`. For `NODE_VERSION=26.15.0` it returns `v26.15.0`; it throws `NODE_VERSION not set in image config` if absent.
  - `sbomCacheKey(imageRef: string): string`. It returns `deployed-sbom-<64 hex>` from `...@sha256:<hex>` and throws for a reference without a digest.
- Produces (CLI, JSON on stdin, result on stdout): `node deployed-sbom.mjs image-manifest-digest <digest>`, `check-local-image <local-id>`, `cyclonedx-referrer` (prints an empty line when none), `node-version`, `cache-key <ref>`. Errors print the message to stderr and exit 1.

- [ ] Write failing tests: index → amd64 digest; manifest list (Docker media type) → amd64 digest; image manifest → given digest; index without amd64 throws; matching/mismatching local id; referrers empty/none/one/two (newest wins)/other artifact type ignored; NODE_VERSION present/absent; cache key from a full AR reference and rejection of a tag reference; CLI `cyclonedx-referrer` prints the digest and `node-version` exits 1 on missing.
- [ ] Run `node --test .github/scripts/deployed-sbom.test.mjs`. Expected: FAIL (module missing).
- [ ] Implement the module.
- [ ] Run `node --test '.github/scripts/*.test.mjs'`. Expected: all pass.
- [ ] Commit `ci: add deployed SBOM helper`.

### Task 2: SBOM shell script and ORAS installer

**Files:**
- Create: `.github/scripts/deployed-sbom.sh` (subcommands below; `set -euo pipefail`; Trivy image constant above)
- Create: `.github/scripts/install-oras.sh` (downloads the pinned tarball, verifies sha256, installs `oras` into `$RUNNER_TEMP/oras-bin`, appends it to `$GITHUB_PATH`)

**Interfaces:**
- Consumes: Task 1 CLI.
- Produces:
  - `deployed-sbom.sh attach <repository> <pushed-digest> <local-image> <workdir>`: resolves the image-manifest digest, checks the local image, generates `<workdir>/sbom.cdx.json` from the local Docker image (`--image-src docker`), then runs `oras attach --artifact-type application/vnd.cyclonedx+json <repository>@<manifest-digest> sbom.cdx.json:application/vnd.cyclonedx+json`.
  - `deployed-sbom.sh fetch <image-ref> <workdir>`: prints `found=true` after pulling the newest CycloneDX attachment into `<workdir>/sbom.cdx.json`. Prints `found=false` when there is none, or (with a `::warning::`) when `oras discover` fails.
  - `deployed-sbom.sh generate <image-ref> <workdir>`: generates `<workdir>/sbom.cdx.json` from a local Docker image.
  - `deployed-sbom.sh scan <workdir>`: runs `trivy sbom --scanners vuln --severity HIGH,CRITICAL --exit-code 1`.

- [ ] Write the local e2e harness outside the repo (`/tmp/gcp-cost-cleanup/e2e/run.sh`). It starts `registry:2` on 127.0.0.1 and a docker-container builder, builds the busybox 1.38.0-r9 test image (`alpine:3.25.0@sha256:69447917…`) and corgi `backend/` with push+load, then asserts:
  - (a) `attach` + `fetch` gives `found=true`, and `scan` exits 1 listing CVE-2026-124747.
  - (b) on an image pushed without attachment, `fetch` gives `found=false`, then `generate` + `scan` still exits 1 with the CVE.
  - (c) corgi backend `attach` + `fetch` + `scan` gives the same result as `trivy image` on it.
  - (d) a mismatched local image makes `attach` fail.
- [ ] Run it. Expected: FAIL (scripts missing).
- [ ] Implement both scripts.
- [ ] Run the harness. Expected: all four assertions pass. Run `shellcheck` on both scripts.
- [ ] Commit `ci: add deployed SBOM script and pinned ORAS installer`.

### Task 3: Workflows

**Files:**
- Modify: `.github/workflows/backend.yml`
  - Give the build step `id: build` and `load: true`.
  - After "Deploy to Cloud Run", add "Install ORAS" and "Attach image SBOM" (both `continue-on-error: true`, `id`s `oras`/`sbom`).
  - Add a warning step `if: steps.oras.outcome == 'failure' || steps.sbom.outcome == 'failure'`.
- Modify: `.github/workflows/audit-nightly.yml`
  - `deployed-image`: add checkout; resolve the image as today plus a `cache-key` output; add Install ORAS; "Fetch deployed image SBOM" (`id: attached`); `actions/cache/restore` if not found; "Pull deployed image" + "Generate SBOM" + `actions/cache/save` only when there is neither an attachment nor a cache hit; "Scan deployed image" runs `deployed-sbom.sh scan`.
  - `deployed-node`: drop the pull; compute `node_version` from `docker buildx imagetools inspect "$IMAGE" --format '{{json .Image.Config.Env}}' | node .github/scripts/deployed-sbom.mjs node-version`.

- [ ] Edit both workflows.
- [ ] Run `actionlint` (pinned binary, not committed), the repo's pin checker (`python .github/scripts/check_action_pins.py .github/workflows`), `node --test '.github/scripts/*.test.mjs'`, and the backend/frontend lint, test and typecheck.
- [ ] Re-run the e2e harness end to end in the workflow's step order (fetch → cache miss → pull → generate → scan).
- [ ] Commit `ci: scan deployed image via deploy-time SBOM`, push, and open the PR.

## Verified only after merge

- `oras attach` and `oras discover` against Artifact Registry with the existing deploy and nightly service accounts.
- The first deploy's attachment.
- How attachments interact with a future cleanup policy's `keepCount`.
