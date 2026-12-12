# mobile-gaming — worker context

Mobile-browser HTML5 games collection. Each game lives in `src/games/<name>/` with a fixed scaffold.

## Project Structure

Every game directory must have exactly these files:
- `index.html`, `game.js`, `state.js`, `renderer.js`, `input.js`, `styles.css`, `levels.json`
- `levels.json` must contain at least 3 levels

Both structural rules are enforced locally by `npm run test:scaffold`
(`scripts/validate-scaffold.js`), which runs as part of `npm test` (pretest).

No `console.log` in `state.js`, `renderer.js`, `input.js`, or `generator.js` — the CI lint check fails on these.

## Build & Test

```bash
npm ci
npm test                  # vitest unit tests
npm run build             # Vite build → dist/
npm run test:e2e          # Playwright E2E (chromium)
```

Bundle size budget enforced by CI: 3,000KB total generated JavaScript
(including Phaser and Three.js vendor chunks), with a 500KB gzipped initial
JavaScript budget per game. CSS remains limited to 150KB. All three budgets
are asserted by one script — `npm run test:bundle-size`
(`scripts/check-bundle-size.js`) — which the CI build step, the local CI
mirror, and the definition-of-done verifier all invoke.

## CI — Argo Workflows on ardenone-cluster (`ci` namespace) only. GitHub Actions are disabled.

**GitHub Actions are disabled across all repos in this environment. Never re-enable them, never add new workflows, never propose them.**

At the start of every work iteration, delete any `.github/workflows/` files and commit the deletion before doing anything else:
```bash
rm -f .github/workflows/*.yml .github/workflows/*.yaml
git add .github/workflows && git commit .github/workflows -m "ci: remove GitHub Actions (Argo Workflows only)"
```

There is a legacy `ci.yml` workflow file that is inert but must not be revived or used as a template.

**CI moved off iad-ci (2026-12-07).** iad-ci is retired (unschedulable since 2026-11-30, hard stop 2026-12-08 17:00 CT); nothing should depend on it. CI runs on Argo Workflows on **ardenone-cluster, namespace `ci`**: shared templates vendored under `declarative-config/k8s/ardenone-cluster/ci/` (upstream `argo-ci-templates`), triggers in `declarative-config/k8s/ardenone-cluster/argo-events/ci-generic-sensor.yml`, Forgejo push webhook to `https://webhooks-ardenone-cluster.ardenone.com/ci-push`; read-only status: `kubectl --server=http://traefik-ardenone-cluster:8001 -n ci get workflows`. Porting recipe: `declarative-config/docs/spot-exit/ci-skeleton.md`. The Pages deploy for this repo uses the shared `website-build` (move-list row 21, NEEDS-PORT until a fresh Cloudflare Pages credential is issued for the website child; its site entry in `ci/website-sites-configmap.yml` runs the unit and level tests before the build). The separate `mobile-gaming-ci` template is move-list row 60 (dormant manual, not ported unless the owner asks). Both are tracked by `declarat-33d4f455`. iad-ci names below describe the retired path, kept as the behaviour the port must preserve.

On the retired iad-ci cluster, CI ran:

- **WorkflowTemplate:** `mobile-gaming-ci` — lives in `jedarden/declarative-config → k8s/iad-ci/argo-workflows/mobile-gaming-ci-workflowtemplate.yml`
- Steps: lint (console.log + scaffold validation) → unit tests + build (parallel) → E2E

Agents have no write path to submit runs on ardenone-cluster; watch read-only with
`kubectl --server=http://traefik-ardenone-cluster:8001 -n ci get workflows`. The retired iad-ci manual
trigger, reference only (do not run):
```bash
kubectl --kubeconfig=/home/coding/.kube/iad-ci.kubeconfig create -f - <<YAML
apiVersion: argoproj.io/v1alpha1
kind: Workflow
metadata:
  generateName: mobile-gaming-ci-manual-
  namespace: argo-workflows
spec:
  workflowTemplateRef:
    name: mobile-gaming-ci
YAML
```

ArgoCD on ardenone-manager syncs declarative-config automatically on push. Never `kubectl apply` directly against any cluster.
