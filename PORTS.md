# Service ports

The project uses the following local service port allocation:

| Port | Service | State |
| --- | --- | --- |
| 3100 | HUB | Reserved. The HUB service is not implemented in this repository yet. |
| 3101 | Main | Implemented |
| 3102 | Builder | Implemented |
| 3103 | Runtime | Implemented |

## Configuration

Port resolution follows this order:

1. Environment variables: `MAIN_SERVER_PORT`, `BUILDER_PORT`, `RUNTIME_PORT`.
2. The `ports` object in `config/bootstrap.example.json` (or the file selected by `BOOTSTRAP_CONFIG`).
3. Built-in defaults: 3101, 3102, 3103.

`HUB_PORT=3100` is documented as a reservation only. No HUB process is started by this repository.

The `.env.example` file documents the intended values. The project does not currently load `.env` files automatically, so set environment variables in the shell if you need to override the JSON configuration.
