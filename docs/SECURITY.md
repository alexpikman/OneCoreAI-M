# OneCoreAI-M Security Model

## 1. Threat Model & Trust Boundary
OneCoreAI-M runs four HTTP services (`HUB:3100`, `Main:3101`, `Builder:3102`, `Runtime:3103`).
- By default, **all four services bind strictly to `127.0.0.1`** (loopback only).
- Binding to wildcard interfaces (`ONECORE_HOST=0.0.0.0` or `::`) **requires `ONECORE_API_TOKEN`**. Without it, services refuse to start with an explicit error.
- `servers/all.ts` keeps `Main` on `127.0.0.1:3101` by default, and the local Preview Proxy (`servers/shared/preview-proxy.ts`) **also defaults strictly to `127.0.0.1`**. Binding the Preview Proxy to `PREVIEW_HOST=0.0.0.0` (or `::`) **requires `ONECORE_API_TOKEN`**; without it, startup fails with an explicit error. Authorization headers are forwarded unchanged to `Main`.

## 2. HTTP Authentication (`ONECORE_API_TOKEN`)
- When `ONECORE_API_TOKEN` is set, every route except `GET /health` (and the static diagnostics HTML page `GET /` on `Main`) requires either:
  - `Authorization: Bearer <token>`, or
  - `x-onecore-token: <token>`.
- Token comparison runs in constant time.
- Missing or invalid tokens return HTTP `401` with a normalized `FORBIDDEN` `ContractError`.
- `Main` automatically forwards `Authorization: Bearer <token>` on outbound calls to `HUB`, `Builder`, and `Runtime`.

### Protected Routes
- `Main (3101)`: `/status`, `/api/diagnostics/*`, `/api/capabilities`, `/api/capabilities/invoke`, `/api/hub/*`, `/api/sync`, `/api/events`.
- `HUB (3100)`: `/api/sync`, `/api/hub/sessions/*`.
- `Builder (3102)`: `/api/sync`.
- `Runtime (3103)`: `/api/sync`.
- **Always open:** `GET /health` on all four services (used by `scripts/services.mjs` and CI).

## 3. `PolicyPrincipal`, Anonymous Principal & `PolicyGate`
- Every `PolicyPrincipal` includes:
  - `id: string`
  - `kind: string`
  - `authenticated: boolean`
  - optional `roles?: readonly string[]`
  - optional `grants?: readonly string[]`
- When a valid `ONECORE_API_TOKEN` is provided to `Main`, the caller is mapped to an authenticated service principal (`id: "service:main"` when `callerId` is omitted, `kind: "service"`, `roles: ["service"]`, `authenticated: true`).
- When no token or caller identity is present, `CapabilityRegistry.invoke()` substitutes `ANONYMOUS_PRINCIPAL` (`id: "anonymous"`, `kind: "anonymous"`, `authenticated: false`).
- `PolicyGate` is **deny-by-default**: if no `PolicyEvaluator` is registered, every check returns `{ allowed: false }`. Omitting `principal` or `callerId` never bypasses `PolicyGate`.
- In `servers/main/index.ts` and `servers/all.ts`, `ENFORCE_POLICY=true` enables mandatory `PolicyGate` enforcement on every `POST /api/capabilities/invoke` request (default remains `false` until a domain Policy Engine is connected, per `ARCHITECTURE.md` decision #5).

## 4. What Is Not Yet Protected
- No per-user accounts, OAuth, or RBAC database yet (single shared service token `ONECORE_API_TOKEN`).
- No TLS termination inside the Node.js servers (place behind a reverse proxy for non-loopback production traffic).
- No module-level sandboxing for untrusted code beyond `worker`/`process` isolation limits.
