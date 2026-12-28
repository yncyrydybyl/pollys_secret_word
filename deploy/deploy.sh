#!/usr/bin/env bash
# One-command deploy of the Polly's Secret Word widget to https://pollys-secret-word.widgets.datanauten.de/
#
#   oc login --web https://api.astra.dtn10.de:6443   # once, by a human
#   deploy/deploy.sh                                  # build widget, helm, oc build, verify
#
# Env: NAMESPACE (default marcade), RELEASE (pollys-secret-word), HOST, SKIP_BUILD=1 (reuse
# apps/widget/dist), SKIP_HELM=1 (only push a new image).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NAMESPACE="${NAMESPACE:-marcade}"
RELEASE="${RELEASE:-pollys-secret-word}"
HOST="${HOST:-pollys-secret-word.widgets.datanauten.de}"
DIST="$ROOT/apps/widget/dist"
CTX="$ROOT/deploy/build-context"

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mxx %s\033[0m\n' "$*" >&2; exit 1; }

command -v oc   >/dev/null || die "oc not found"
command -v helm >/dev/null || die "helm not found"
oc whoami >/dev/null 2>&1 || die "not logged in to OpenShift: run 'oc login --web https://api.astra.dtn10.de:6443' (or paste a token from the console) and retry"
oc get project "$NAMESPACE" >/dev/null 2>&1 || die "no access to namespace $NAMESPACE (NAMESPACE=... to override)"

if [[ "${SKIP_BUILD:-}" != 1 ]]; then
  say "Building widget"
  cd "$ROOT"
  npm ci
  npm run build -w @polly/widget
fi
[[ -f "$DIST/index.html" ]] || die "$DIST/index.html missing - widget build failed?"

say "Staging build context in $CTX"
rm -rf "$CTX"
mkdir -p "$CTX"
cp "$ROOT/deploy/Dockerfile" "$CTX/"
cp -r "$ROOT/deploy/nginx" "$CTX/nginx"
cp -r "$DIST" "$CTX/dist"

# Keep the previous release's hashed assets (lazy chunks) for 14 days: a page that is still open
# (widget in Element, game APK) loads chunks of its own version after a redeploy and would get 404.
say "Carrying over previous assets (<= 14 days old)"
PREV="$CTX/prev-assets"; mkdir -p "$PREV"
if oc -n "$NAMESPACE" exec deploy/pollys-secret-word -- tar -C /usr/share/nginx/html/assets -cf - . 2>/dev/null | tar -C "$PREV" -xf - 2>/dev/null; then
  find "$PREV" -type f \( -name '*.gz' -o -mtime +14 \) -delete
  cp -rn "$PREV"/. "$CTX/dist/assets/"   # -n: never overwrite files of this build
  echo "  $(find "$PREV" -type f | wc -l) previous files kept"
else
  echo "  no running pod to copy from (first deploy?)"
fi
rm -rf "$PREV"

if [[ "${SKIP_HELM:-}" != 1 ]]; then
  say "helm upgrade --install $RELEASE (ns $NAMESPACE)"
  helm upgrade --install "$RELEASE" "$ROOT/deploy/helm/pollys-secret-word" \
    -n "$NAMESPACE" --server-side=false \
    --set route.host="$HOST" \
    --set image.repository="image-registry.openshift-image-registry.svc:5000/$NAMESPACE/pollys-secret-word"
fi

say "oc start-build pollys-secret-word --from-dir (binary Docker build on cluster)"
oc -n "$NAMESPACE" start-build pollys-secret-word --from-dir="$CTX" --follow --wait

say "Waiting for rollout"
oc -n "$NAMESPACE" rollout status deploy/pollys-secret-word --timeout=180s

say "Verifying https://$HOST/"
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "https://$HOST/healthz" || true)
  [[ "$code" == 200 ]] && break
  sleep 5
done
[[ "$code" == 200 ]] || die "healthz returned $code (cert-manager may still be issuing the certificate; check: oc -n $NAMESPACE get route pollys-secret-word -o yaml)"
curl -sSI "https://$HOST/" | grep -iE '^(HTTP|content-security-policy|cache-control)' || true
asset=$(curl -s "https://$HOST/" | grep -oE '/assets/[^"]+\.js' | head -1 || true)
[[ -n "$asset" ]] && curl -sSI "https://$HOST$asset" | grep -iE '^(HTTP|cache-control|content-type)'
say "Deployed: https://$HOST/   (local mode: https://$HOST/?mode=local)"
