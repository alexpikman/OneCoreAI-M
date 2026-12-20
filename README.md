# OneCoreAI-M

A modular Node.js service foundation for the OneCoreAI architecture.

## Requirements

- Node.js 22.6.0 or newer
- npm

## First launch

From the repository root:

```bash
npm install
npm run check
npm run build
```

Start the three implemented services in separate terminals:

Terminal 1, Builder:

```bash
npm run start:builder
```

Terminal 2, Runtime:

```bash
npm run start:runtime
```

Terminal 3, Main:

```bash
npm run start:main
```

Main serves the diagnostics page at [http://127.0.0.1:3101/](http://127.0.0.1:3101/).

The `npm run dev` command builds the project and starts Main only. Builder and Runtime remain separate processes and must be started separately when needed.

## Service ports

- Main: 3101
- Builder: 3102
- Runtime: 3103
- HUB: 3100 reserved for a future integration; no HUB service is included in this repository yet.

See [PORTS.md](PORTS.md) for configuration precedence and environment-variable details.

## Configuration

The default configuration is `config/bootstrap.example.json`. Set `BOOTSTRAP_CONFIG` to use another bootstrap configuration file. Environment variables `MAIN_SERVER_PORT`, `BUILDER_PORT`, and `RUNTIME_PORT` override the corresponding JSON values.

The repository includes `.env.example` as a reference. It does not currently load `.env` files automatically.
