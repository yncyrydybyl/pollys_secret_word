# Deploying Polly's Secret Word

Target: **https://pollys-secret-word.widgets.datanauten.de/**, deployed exactly like Bunkerfunk and Antastic: a Helm release in
namespace `marcade` on the Datanauten Astra OpenShift cluster (`https://api.astra.dtn10.de:6443`),
on-cluster binary Docker build, nginx-unprivileged, cert-manager edge TLS on the Route
(`*.widgets.datanauten.de` → `lb.astra.dtn10.de`).

```bash
oc login --web https://api.astra.dtn10.de:6443   # once, human step
deploy/deploy.sh                                  # npm ci + build, helm, oc start-build, rollout, verify
```

Options: `SKIP_BUILD=1` (reuse `apps/widget/dist`), `SKIP_HELM=1` (only a new image), `NAMESPACE=`, `HOST=`, `RELEASE=`.
Rollback: `oc -n marcade rollout undo deploy/pollys-secret-word`.

| File | What |
|---|---|
| `Dockerfile` | alpine stage precompresses `dist/` (gzip + brotli), `nginx-unprivileged` serves it on :8080 |
| `nginx/default.conf.template` | CSP, cache rules, SPA fallback, `/healthz`; envsubst `POLLY_CONNECT_SRC`, `POLLY_FRAME_ANCESTORS` |
| `helm/pollys-secret-word/` | BuildConfig + ImageStream + Deployment (ImageChange trigger) + Service + Route |
| `deploy.sh` | the one command |

Headers: `index.html` no-cache; `/assets/*` immutable with br/gzip; no `X-Frame-Options`
(framing via CSP `frame-ancestors … *`, Element Desktop frames from `vector://vector`);
`connect-src 'self'` because the game needs no network (room traffic is widget-API postMessage).

Local image check: `podman build -t pollys-secret-word ctx && podman run --rm -p 18081:8080 pollys-secret-word` with
`ctx/{Dockerfile,nginx/,dist/}`.
