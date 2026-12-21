# OneCoreAI Control Center (`/ui/`)

Единая визуальная оболочка управления и наблюдаемости платформы **OneCoreAI-M**, встроенная в сервер `Main` (`servers/main/static/`). Построена на **React 19 + TypeScript + Vite + Tailwind CSS v4** со светлой темой по умолчанию и переключателем в тёмную тему (`[data-theme="dark"]`). Отдельный HTTP-сервер для UI не создаётся.

Корневой маршрут `/` открывает **главную страницу OneCoreAI-M** с переходом в управление системой (`/ui/`), **OneCore Studio** (`/studio/` или `:3102`) и техническую диагностику (`/diagnostics`).

## Сборка и запуск

```bash
# Установка зависимостей UI (один раз)
npm --prefix ui install --no-audit --no-fund

# Сборка статического бандла в servers/main/static/
npm run build:ui

# Запуск платформы (Main отдаёт UI по адресу /ui/, Preview Proxy проксирует :3130 -> :3101)
npm run dev
```

## Разделы Control Center (9 представлений)

1. **Overview** (`ui/src/pages/Overview.tsx`) — общий статус платформы (`Healthy` / `Degraded` / `Unavailable`), 5 серверных контуров, модули, возможности, сессии HUB, недавние коммуникации, предупреждения и превью журнала.
2. **Architecture** (`ui/src/pages/Architecture.tsx`) — интерактивная карта связей процессов, ядра, реальных модулей и направлений с переключением **AS-IS / TO-BE / Сравнение**.
3. **Processes** (`ui/src/pages/Processes.tsx`) — монитор 5 контуров (`Main :3101`, `HUB :3100`, `Builder :3102`, `Runtime :3103`, `Preview Proxy :3130`): PID, порт, uptime, запросы/ошибки, память, Circuit Breakers (`Not Available` при отсутствии метрик).
4. **Modules** (`ui/src/pages/Modules.tsx`, `ui/src/pages/ModuleDetail.tsx`, `ui/src/pages/Directions.tsx`) — единый обозреватель модулей с видом «По направлениям» (7 направлений), фильтрами по состоянию/изоляции/процессу/направлению/доступности, управлением lifecycle, загрузкой плагинов и карточкой модуля.
5. **Capabilities** (`ui/src/pages/Capabilities.tsx`) — реестр контрактов, статус `PolicyGate`, метрики модуля-провайдера и ручной вызов через `POST /api/capabilities/invoke`.
6. **Communication** (`ui/src/pages/Communication.tsx`) — трассировка взаимодействий (`sync_api`, `event_bus`, `event_relay`, `capability_invoke`, `hub_proxy`), состояние SSE и инспектор корреляций.
7. **HUB** (`ui/src/pages/HubMonitor.tsx`) — монитор персистентных сессий `/api/hub/sessions`, контекста, задач, запросов, `checkpoint` и `recovery`.
8. **Events** (`ui/src/pages/Events.tsx`) — объединение live SSE (`/api/events/stream`) и буфера `/api/diagnostics/events` с фильтрами по `eventName`, модулю и `correlationId`.
9. **Logs & Diagnostics** (`ui/src/pages/LogsDiagnostics.tsx`, `ui/src/pages/Journal.tsx`) — системные логи и ошибки (`HealthAggregator`), состояние Circuit Breakers, план запуска `Dependency Planner` и персистентный Журнал (`journal.query@1` / `journal.record@1`).

## Read-only телеметрия и диагностические API (`servers/*`)

- `GET /process` (`Main`, `HUB`, `Builder`, `Runtime`) — PID, порт, `startedAt`, `uptimeMs`, счётчики входящих/исходящих запросов и ошибок, память процесса.
- `GET /api/diagnostics/processes` — агрегированная телеметрия 5 контуров (включая `Preview Proxy`) и состояния `CircuitBreaker`.
- `GET /api/diagnostics/logs` — записи `HealthAggregator`, состояния `CircuitBreaker` контуров и снимок плана запуска `BootstrapHost.getLaunchPlan()`.
- `GET /api/diagnostics/communications` — ограниченный буфер трассировки вызовов `Sync API`, `EventBus`, `Event Relay`, `Capability Invoke` и `HUB Proxy`.
- `GET /api/diagnostics/topology` — граф зарегистрированных модулей, контрактов и связей по контурам (`main`, `hub`, `builder`, `runtime`).
- Все перечисленные маршруты, кроме статических файлов `/ui/` и `GET /health`, защищаются `ONECORE_API_TOKEN` при его наличии.
