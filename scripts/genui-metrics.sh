#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo "usage: $0 --project PROJECT_ID [--service corgi-backend] [--dashboard] [--dry-run]" >&2
}

project=""
service="corgi-backend"
dashboard=false
dry_run=false

while [ $# -gt 0 ]; do
  case "$1" in
    --project) project="${2:-}"; shift 2 ;;
    --service) service="${2:-}"; shift 2 ;;
    --dashboard) dashboard=true; shift ;;
    --dry-run) dry_run=true; shift ;;
    *) echo "unknown argument: $1" >&2; usage; exit 2 ;;
  esac
done

if [ -z "$project" ]; then
  echo "--project is required" >&2
  usage
  exit 2
fi

if ! [[ "$service" =~ ^[a-z]([-a-z0-9]*[a-z0-9])?$ ]]; then
  echo "--service must be a Cloud Run service name" >&2
  exit 2
fi

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
metrics_dir="$here/docs/monitoring/genui-metrics"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

for definition in "$metrics_dir"/*.json; do
  name="$(basename "$definition" .json)"
  config="$work/$name.json"
  sed "s/SERVICE_NAME/$service/g" "$definition" > "$config"
  if $dry_run; then
    echo "would upsert metric $name --project=$project"
    cat "$config"
    continue
  fi
  if gcloud logging metrics describe "$name" --project="$project" > /dev/null 2>&1; then
    gcloud logging metrics update "$name" --project="$project" --config-from-file="$config"
  else
    gcloud logging metrics create "$name" --project="$project" --config-from-file="$config"
  fi
done

if $dashboard; then
  if $dry_run; then
    echo "would create dashboard from docs/monitoring/genui-dashboard.json --project=$project"
  else
    gcloud monitoring dashboards create --project="$project" \
      --config-from-file="$here/docs/monitoring/genui-dashboard.json"
  fi
fi
