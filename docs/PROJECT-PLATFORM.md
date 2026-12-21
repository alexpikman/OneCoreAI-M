# Main Project Platform

The first project-platform implementation is owned by the Main service. Main is the only service that authenticates a human user and decides whether that user owns a project. Builder receives only a short-lived, signed project scope from Main over the internal service channel.

## Initial administrator

Choose one bootstrap method.

### Environment bootstrap

Set these variables for the Main process before its first start:

- `ONECORE_ADMIN_USERNAME`: initial administrator login.
- `ONECORE_ADMIN_PASSWORD`: initial administrator password, at least 12 characters.
- `MAIN_PLATFORM_STORAGE_PATH` (optional): platform database path. Default: `.onecoreai/main/platform.json`.

Main creates the initial administrator only when the user database is empty. The password is stored as a salted scrypt hash. Keep the environment secret out of source control and logs.

### One-time HTTP bootstrap

If environment bootstrap is not used, set `ONECORE_ADMIN_BOOTSTRAP_TOKEN` to a high-entropy secret before starting Main. Then send one request to `POST /api/auth/bootstrap` with `bootstrapToken`, `username`, and `password` (minimum 12 characters). The endpoint is disabled when the variable is absent and permanently refuses further bootstrap after the first administrator exists.

## Service credentials

Main and Builder must share:

- `ONECORE_API_TOKEN`: internal HTTP service credential. Main uses it for the Main-to-Builder request.
- `ONECORE_INTERNAL_SECRET`: recommended HMAC key of at least 32 characters, identical in both processes. If omitted, the API token is used as the HMAC key and must itself be at least 32 characters for signed project scopes.

Neither value is sent to the browser. The Builder UI authenticates with Main using an HttpOnly session cookie and accesses its layout API through Main.

## HTTP API

All endpoints are served by Main on its configured port (default 3101).

### Sessions

- `GET /api/auth/status`
- `POST /api/auth/login` with `username` and `password`
- `GET /api/auth/me`
- `POST /api/auth/logout`

Sessions use random opaque tokens, store only token hashes, expire after 12 hours, and are issued in HttpOnly, SameSite=Strict cookies. Mutating browser requests are checked against the request origin. The Builder origin on the same host is explicitly trusted for its cookie-authenticated requests.

### Projects

- `GET /api/projects`
- `POST /api/projects` with `name`, optional `description`, and optional `scaffoldHome`
- `GET /api/projects/:projectId`
- `POST /api/projects/:projectId/scaffold-home` to create starter home-page entities/placements (including a built-in Studio transition)
- `PATCH /api/projects/:projectId` with optional `name` and `description`
- `DELETE /api/projects/:projectId`

Project access is owner-only in this first implementation. A project ID supplied by a client never grants access by itself.

### Entities and placements

- `GET /api/projects/:projectId/entities`
- `POST /api/projects/:projectId/entities` with `type`, optional `data`, and optional `configuration`
- `PATCH /api/projects/:projectId/entities/:entityId`
- `DELETE /api/projects/:projectId/entities/:entityId` (only when no placement references it)
- `GET /api/projects/:projectId/placements`
- `POST /api/projects/:projectId/placements` with `entityId`, optional `parentId`, `region`, `position`, and `overrides`
- `PATCH /api/projects/:projectId/placements/:placementId`
- `DELETE /api/projects/:projectId/placements/:placementId` (only when no child placements reference it)
- `PATCH /api/projects/:projectId/placements` with `placementIds` and optional shared `region`, `parentId`, and `positionStart` for an atomic group move

Entity IDs and placement IDs are independent. A project can place one entity more than once. Moving one placement or a group changes its region, parent, or position without changing entity or placement IDs. Parent relationships are checked for cycles. Every referenced entity and parent placement is checked inside the same project boundary.

### Main-to-Builder scope

- `GET /api/projects/:projectId/builder-context`

Main authenticates the session, checks project ownership, signs a 60-second `ProjectScope`, and sends it to Builder with the internal service credential. Builder verifies both credentials before accepting the scope. The signed scope is never returned to the browser.

## Builder and Control Center

OneCore Studio at the Builder service root (or via Main's `/studio/` route) uses the Main session cookie and the project APIs above. Opening a project via `/project/:projectId` renders the project's configured home page from its entities and placements with a built-in transition into OneCore Studio (`/studio/?projectId=:projectId`). It can:

- List and create projects (with optional starter home-page scaffolding).
- Load the selected project's entities and placements.
- Create entities and place them in one of the five workspace regions.
- Nest placements under another placement.
- Edit entity type, JSON data, configuration, placement region, parent, and overrides.
- Delete a placement; an entity is deleted only when no other placement references it.
- Save the five-panel workspace dimensions through the existing Main-to-Builder layout proxy.

The Control Center's Projects section reads the same Main-owned project, entity, and placement records. It is a read-only structure view; editing remains in OneCore Studio. Both interfaces use the same Main session and the same project graph. No Builder-owned project or entity database is created.

## Current boundaries

Project access is owner-only. Project invitations/shared roles, cross-project entity sharing, project version history/rollback, drag-and-drop tree editing, a complete system block renderer, centralized theme/palette inheritance, and a scoped agent-facing Builder editing API are not implemented yet. These must extend the existing project store and authorization boundary, not introduce parallel registries. The Builder UI is a helper, not a prerequisite: future agents and other authorized clients must be able to use the same project/structure capabilities without opening the visual editor.
