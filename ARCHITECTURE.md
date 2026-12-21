# OneCoreAI Architecture

## 1. Архитектурные инварианты
1. **Изоляция данных и отсутствие обходных связей:** модуль не читает и не пишет напрямую в чужие хранилища, таблицы или внутренние структуры; обмен только через объявленные контракты и шину событий.
2. **Запрет доменной логики в ядре и Bootstrap:** логика агентов, моделей, роутинга, инструментов, памяти, планирования, аналитики и файлов живёт только во внешних модулях. `Bootstrap / Host` — технический загрузчик запуска/остановки без бизнес-логики и привязки к логике серверов.
3. **Разделение конфигурации и состояния:** `Configuration` (декларативные настройки, параметры портов, включая пользовательские инструкции модулей) отделена от `State Manager` (оперативное состояние, статусы модулей, сессии, точки восстановления).
4. **Контрактность и версионирование:** у каждого модуля есть манифест (версия API, зависимости, предоставляемые/потребляемые API, события, разрешения). Изменения без контроля версий и совместимости запрещены.
5. **Отказоустойчивость по умолчанию:** межмодульные вызовы и системные задачи имеют тайм-ауты, обработку ошибок, контролируемые ретраи, изоляцию отказов и механизм восстановления.

## 2. Границы ядра, серверных единиц и модулей
- **Bootstrap / Host:** минимальный доверенный загрузчик процесса (чтение стартового конфига и переменных окружения, валидация манифестов и параметров, расчёт порядка зависимостей, регистрация и базовый запуск/остановка). Не является доменным модулем.
- **Системные модули ядра:** `Module Registry`, `Capability Registry` (`core/capabilities/`), `Dependency Plan & Lifecycle` (`core/lifecycle/`), `Error Boundary & Circuit Breaker` (`core/isolation/`), `ConfigProvider & StateStore` (`core/storage/`), `Health Aggregator` (`core/observability/`), `Policy Contract` (`core/policy/`), `Event Bus` (`core/event-bus/`), `Sync API` (`core/sync-api/`).
- **Серверные единицы и порты (`servers/`, независимые процессы поверх ядра):**
  - **HUB (`3100` по умолчанию, `HUB_PORT`):** слой хранения контекста сессий, чекпоинтов и восстановления после перезапуска (`GET /health`, `POST /api/sync`, REST `/api/hub/sessions/*`). HUB является **хранилищем и слоем восстановления, не исполнителем** — прямые вызовы моделей и Model Router в HUB не размещаются.
  - **Main (`3101` по умолчанию, `MAIN_SERVER_PORT`):** `GET /health`, `GET /status` (реестр модулей, замеры задержек и параллельные опросы HUB/Builder/Runtime с ограниченным тайм-аутом без взаимной блокировки), `GET /api/capabilities`, `POST /api/capabilities/invoke`, `GET /api/diagnostics/health`, `GET /api/diagnostics/events`, прокси `/api/hub/*` через `runWithBoundary` + `CircuitBreaker`, `POST /api/sync`, `POST /api/events` и минимальный диагностический экран (`GET /`).
  - **Builder (`3102` по умолчанию, `BUILDER_PORT`):** отдельный процесс контура конструктора с `GET /health` и `POST /api/sync`.
  - **Runtime (`3103` по умолчанию, `RUNTIME_PORT`):** отдельный процесс контура исполнения с `GET /health` и `POST /api/sync`.
- **Доменные модули (строго вне ядра):** `Agents`, `Models`, `Model Routing`, `Tools`, `Skills`, `Planning`, `Memory`, `Interface`, `Analytics`, `Evaluation`, `Storage`.

## 3. Принятые решения (ADR-мини)
- **Стек технологий:** TypeScript + Node.js (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`; Express в связке с Vite в dev-режиме, сборка через `esbuild`, встроенный test runner Node.js `node:test`, проверка типов `tsc`; фронтенд — React, TypeScript, Tailwind CSS, Lucide Icons, Vite). Без лишних сторонних зависимостей в базовом ядре, HTTP-адаптерах и диагностическом экране.
- **Изоляция:** гибридная (единый контракт; лёгкие модули могут работать в общем процессе, тяжёлые/изолируемые — в отдельных процессах/воркерах). Четыре серверных контура (`HUB`, `Main`, `Builder`, `Runtime`) работают как отдельные процессы с независимыми HTTP-слушателями и graceful shutdown под управлением `scripts/services.mjs`.
- **Взаимодействие:** синхронный API (запрос-ответ) + асинхронная шина событий.
- **Данные и файлы:** каждый модуль владеет собственным хранилищем; файлы/артефакты — через доменный модуль `Storage` по правам.
- **Discovery внутри Registry:** отдельный сервис обнаружения не создаём, пока модули не выходят за пределы текущей топологии и не требуют отдельного слоя.
- **Конфигурация, запуск серверов и диагностический UI:** `HUB_PORT=3100`, `MAIN_SERVER_PORT=3101`, `BUILDER_PORT=3102`, `RUNTIME_PORT=3103` заданы в конфигурации (`env → JSON → defaults`, целое число `1..65535`; для HUB дополнительно `HUB_HOST` и `HUB_STORAGE_PATH`). HTTP-слой в `servers/` работает как тонкий адаптер над готовым ядром (`BootstrapHost`, `ModuleRegistry`, `CapabilityRegistry`, `HealthAggregator`, `SyncApi`, `EventBus`) и возвращает ошибки в едином формате `ContractError`. Минимальный технический экран на порту `3101` (`servers/main/diagnostics.ts`) отображает статусы `3100`/`3101`/`3102`/`3103` и задержки, реестр модулей, реестр возможностей, сессии HUB и ленту событий/ошибок границы Main без доменной логики и без изменения `core/`.

## 4. Контракты, шина событий и синхронный API
- **Sync API Envelope (`core/contracts/`):**
  - Запрос (`SyncApiRequest`): `requestId`, `contractName`, `apiVersion`, `action`, `payload`, опционально `timeoutMs`, `callerId`, `meta`, `trace`.
  - Успешный ответ (`SyncApiSuccess`): `requestId`, `ok: true`, `data`, опционально `meta`.
  - Ошибочный ответ (`SyncApiFailure`): `requestId`, `ok: false`, `error: ContractError`.
- **Event Envelope (`core/contracts/`):** единое поле `contractVersion` (без дублирующего `version`), `eventId`, `eventName`, `timestamp` (ISO), `sourceModuleId`, `payload`, опционально `correlationId`, `causationId`.
- **Contract Error (`core/contracts/`):** коды `VALIDATION_ERROR`, `UNSUPPORTED_VERSION`, `TIMEOUT`, `NOT_FOUND`, `FORBIDDEN`, `INTERNAL_ERROR`; поля `code`, `message`, `retryable`, опционально `details` (`JsonValue`), `causeCode`, `target`. Нормализация сохраняет `cause` и контекст, неизвестные исключения сводятся к `INTERNAL_ERROR`.
- **SemVer и совместимость (`core/contracts/semver.ts`):** поддержка `MAJOR.MINOR.PATCH`, prerelease и build metadata (build metadata не влияет на порядок). Несовместимы разные `MAJOR` и завышенный `MINOR` при том же `MAJOR`; `PATCH`-различия и меньший/равный `MINOR` в рамках одного `MAJOR` совместимы. Prerelease совместим только с prerelease, стабильная версия — только со стабильной (`PRERELEASE_MISMATCH` при смешении; коды причин отказа: `MAJOR_MISMATCH`, `REQUIRED_MINOR_UNAVAILABLE`, `PRERELEASE_MISMATCH`, `INVALID_VERSION`).
- **Event Bus (`core/event-bus/`):** подписки `subscribe()`, `on()`, `once()` с функцией отписки; валидация `EventEnvelope` при `publish()` до доставки подписчикам; параллельная доставка с ожиданием всех обработчиков; тайм-аут обработчика по умолчанию `30000` мс (30 сек) с очисткой таймера; изоляция ошибок подписчиков и нормализация через `normalizeContractError()`.
- **Sync API (`core/sync-api/`):** регистрация по паре `contractName + action` с запретом дубликатов (`SyncApiRegistrationError`, без тихой перезаписи); входящая и исходящая валидация конвертов; проверка SemVer-совместимости; контроль `timeoutMs` с возвратом `TIMEOUT` и нормализация ошибок с сохранением `requestId` и контекста.

## 5. Чек-лист ревизора перед приёмкой кода
- [ ] Нет доменной логики в ядре, `Bootstrap`, HTTP-слое (`servers/`) и диагностическом экране (`3101`).
- [ ] Нет прямого обращения одного модуля к внутренностям/БД другого.
- [ ] Настройки (включая порты `3101` / `3102` / `3103`) и оперативное состояние не смешаны; буфер диагностической ленты в памяти ограничен.
- [ ] Все внешние вызовы, опросы контуров (`3100`/`3102`/`3103`), обработчики событий и фоновые операции защищены тайм-аутами и нормализованной обработкой ошибок.
- [ ] Тесты прогнаны и зелёные (`tsc --noEmit`, сборка, `node:test`), код соответствует контракту без лишних абстракций.

## 6. Зафиксированные архитектурные решения
1. **HUB как независимый контур:** `HUB` (`3100`) входит в `scripts/services.mjs` наряду с `Builder` (`3102`), `Runtime` (`3103`) и `Main` (`3101`). Порядок запуска: `hub → builder → runtime → main`; порядок остановки обратный.
2. **Владелец Capability Registry:** единый `CapabilityRegistry` централизован в `Main`. Остальные контуры используют его через Sync API; дублирующие реестры возможностей не создаются.
3. **Роль HUB:** HUB — **хранилище контекста и слой восстановления, а не исполнитель**. Выполнение запросов к моделям и Model Router относятся к `Runtime`.
4. **Два режима запуска:** `npm run services -- start` запускает четыре независимых процесса (production-топология с изоляцией сбоев); `npm start` / `npm run dev` (`servers/all.ts`) запускает все четыре контура в одном процессе для разработки. Оба режима используют общий набор системных адаптеров (`servers/main/diagnostics-adapter.ts`).
5. **PolicyGate и граница доверия HTTP:** `ANONYMOUS_PRINCIPAL` (`authenticated: false`) подставляется автоматически, если `principal`/`callerId` не переданы — `PolicyGate` невозможно обойти. Все HTTP-контуры по умолчанию слушают `127.0.0.1`; bind на wildcard (`0.0.0.0`/`::`) без `ONECORE_API_TOKEN` запрещён при старте. Подробнее — `docs/SECURITY.md`.
6. **Планирование зависимостей:** каноническим планировщиком запуска является `planModuleLaunch` (`core/lifecycle/dependency-plan.ts`). Функция `resolveDependencyOrder` (`core/lifecycle/dependency-order.ts`) помечена `@deprecated`; общий helper `satisfiesVersion` переиспользуется без дублирования.
7. **Мониторинг здоровья и автовосстановление:** `BootstrapHost` предоставляет периодический планировщик `startHealthMonitor(intervalMs)` / `stopHealthMonitor()` с защитой от наложения проверок и автоматической остановкой в `host.stop()`. При `health() -> unhealthy` и наличии `adapter.recover` вызывается `recover(moduleId)`; при сбое старта `rollbackStarted` освобождает ресурсы уже инициализированных модулей (сохраняя статус `failed` у упавшего); `stop()` не блокируется ошибкой одного модуля.
8. **Единая конфигурация HUB:** `ports.hub` (по умолчанию `3100`, env `HUB_PORT`) включён в `ServicePorts` и `loadBootstrapConfig` наравне с `mainServer`, `builder` и `runtime`. `Main` и `scripts/services.mjs` используют `HUB_HOST` (нормализуя wildcard-адреса `0.0.0.0`/`::` к `127.0.0.1` для клиентских запросов).
9. **Изоляция модулей (Волна 3 / A.4 / A.5):** `BootstrapHost` поддерживает `isolatedEntries` для манифестов с `resources.isolation = 'worker'` (`WorkerIsolatedAdapter` на `node:worker_threads` с `resourceLimits` по `memoryMb`) и `'process'` (`ProcessIsolatedAdapter` на `node:child_process#fork` IPC). `ProcessIsolatedAdapter.stop()` выполняет `SIGTERM`, ждёт тайм-аут (`stopTimeoutMs`, по умолчанию `5000` мс) и при игнорировании отправляет `SIGKILL` с предупреждением в лог. Поле `memoryMb` применяется **только к Worker** через `resourceLimits`; для `Process` оно не применяется (валидатор манифеста выводит предупреждение).
10. **Межпроцессная шина событий (Волна 3 / A.2):** `EventBus` поддерживает подключаемый `EventTransport`; в `servers/shared/event-relay.ts` реализован `createHttpEventRelayTransport` поверх `POST /api/events` (с сохранением `correlationId`/`causationId`, заголовком `x-onecore-event-relay: 1` для защиты от echo-циклов, передачей `ONECORE_API_TOKEN`, изоляцией ошибок недоступного получателя через `Promise.allSettled`). Штатные точки запуска (`servers/{main,hub,builder,runtime}/index.ts`) подключают Event Relay автоматически.
11. **Разделение персистентности (Волна 3 / A.3, путь 2):** `StateStore` по умолчанию — **in-memory**. Для персистентности необходимо явно передать `FileStatePersistence` (атомарная запись через `.pid.uuid.tmp`). Модули, которым нужна персистентность, объявляют это в манифесте через опциональное поле `requiresPersistence: true`. Хранилище `HubSessionStore` строго отделено от `StateStore` и будущей долговременной памяти (`Memory`).
12. **Границы автоматического recovery (A.6):** периодический `checkHealth()` автоматически вызывает `recover()` **только** для модулей в статусе `running` или `degraded`, вернувших `unhealthy`. Модули в статусе `failed` (например, после аварийного завершения изолированного worker/process) автоматически не опрашиваются и требуют ручного вызова `recover(moduleId)`.
13. **Preview Proxy (A.1):** локальный Preview Proxy (`servers/shared/preview-proxy.ts`) по умолчанию слушает строго `127.0.0.1`. Привязка `PREVIEW_HOST=0.0.0.0` (или `::`) разрешена **только** при заданном `ONECORE_API_TOKEN`.

## 7. Карта источников истины

| Данные / ответственность | Владелец (Source of Truth) | Текущий статус хранения |
| --- | --- | --- |
| Реестр модулей и их статусы | `ModuleRegistry` в `Main` | In-memory (восстанавливается из манифестов) |
| Реестр возможностей | `CapabilityRegistry` в `Main` | In-memory (обновляется из манифестов и адаптеров) |
| Порядок запуска и lifecycle | `BootstrapHost` + `planModuleLaunch` | Runtime-состояние процесса |
| Незавершённые сессии, чекпоинты, восстановление | `HubSessionStore` в `HUB` (`3100`) | Персистентный JSON (атомарная запись, `.lock` от второго процесса) |
| Оперативное состояние модулей ядра | `StateStore` в `core/storage/` | In-memory по умолчанию; опционально `FileStatePersistence` (`requiresPersistence`) |
| Конфигурация и секреты модулей | `ConfigProvider` в `core/storage/` | In-memory (разделено от state) |
| События и ошибки границы | `EventBus` (`core/event-bus/`) | In-process + HTTP relay (`createHttpEventRelayTransport`, подключён во всех 4 серверах) |
| Долговременная память (Memory) | Внешний доменный модуль (будущий) | Не реализовано |

## 8. Таблица «механизм → статус подключения»

| Механизм | Реализован | Подключён штатно |
| --- | --- | --- |
| HTTP Authentication | Да | Да |
| Anonymous Principal | Да | Да |
| Worker Isolation | Да | Нет (механизм готов, доменные модули не используют) |
| Process Isolation | Да | Нет (`SIGTERM → timeout → SIGKILL`, `memoryMb` не применяется) |
| Event Relay | Да | Да (`servers/{main,hub,builder,runtime}/index.ts`) |
| File State Persistence | Да | Нет (выбран путь 2: `StateStore` по умолчанию in-memory) |
| HUB Lock | Да | Да |
| Health Monitoring | Да | Да |
| Recovery | Да | Частично (только `unhealthy` во время health check; `failed` — ручной `recover()`) |
| Preview Proxy | Да | Да (`127.0.0.1` по умолчанию; `0.0.0.0` только с `ONECORE_API_TOKEN`) |
| Action Journal (`modules/journal/`) | Да | Да (`journal.record@1`, `journal.query@1`, зарегистрирован через манифест) |
| Web UI (`ui/` → `servers/main/static/`) | Да | Да (`Main` отдаёт `/ui/` без отдельного сервера) |
| SSE Real-time Stream (`servers/main/sse.ts`) | Да | Да (`GET /api/events/stream`, события жизненного цикла ядра) |
| Direction Registry (`core/direction-registry/`) | Да | Да (`config/directions.json`, маршрутизация 7 направлений → контуры) |
| Dynamic Module Loader (`core/module-loader/loader.ts`) | Да | Да (`import()`, `Worker`, `fork()`, проверка `apiVersion` и `permissions`) |
| Module Watcher (`core/module-loader/watcher.ts`) | Да | Да (подключён к `pluginsDirectory` в `Main` и `servers/all.ts`) |
| Plugin Upload & Lifecycle API (`servers/main/server.ts`) | Да | Да (`/api/directions*`, `/api/modules*`) |

## 9. Гейт готовности к Блоку B (первый функциональный модуль)
- [x] **A.1:** Preview Proxy закрыт (`127.0.0.1` по умолчанию, `0.0.0.0` только с токеном).
- [x] **A.2:** Event Relay подключён в штатном запуске всех четырёх серверов.
- [x] **A.3:** Выбран и зафиксирован путь 2 (`StateStore` по умолчанию in-memory, `requiresPersistence` в схеме).
- [x] **A.4:** `ProcessIsolatedAdapter.stop()` — `SIGTERM` → тайм-аут → `SIGKILL` с логом.
- [x] **A.5:** Ограничение `memoryMb` для Process задокументировано, добавлено предупреждение в `validateManifest`.
- [x] **A.6:** Границы автоматического и ручного `recover()` задокументированы в коде и `ARCHITECTURE.md`.
- [x] **A.7:** Таблица «механизм → статус подключения» добавлена.
- [x] **B.1–B.5:** Инфраструктурный модуль `journal` реализован (`contracts/journal_record@1.ts`, `contracts/journal_query@1.ts`, `modules/journal/`), подключён через манифест и проверен архитектурными тестами (`CI-8`).

## 10. Встроенный веб-интерфейс (UI) и реалтайм (SSE)
- **Размещение:** исходники в `ui/` (React 19 + TypeScript + Vite + Tailwind CSS v4), результат сборки — статика в `servers/main/static/`.
- **Раздача:** `Main` обслуживает `GET /ui` (`302` → `/ui/`) и `GET /ui/*` через `servers/main/static-ui.ts` с проверкой path traversal и корректными `content-type`. Отдельный сервер для UI не создаётся.
- **Граница безопасности:** статическая оболочка (`/ui/`, JS/CSS) доступна без токена, тогда как все API-эндпоинты (`/status`, `/api/*`, `/api/events/stream`) по-прежнему защищаются `ONECORE_API_TOKEN`. При HTTP `401` интерфейс запрашивает токен у пользователя и хранит его только в `localStorage` браузера.
- **Реалтайм (SSE):** `GET /api/events/stream` (`servers/main/sse.ts`) транслирует события `EventBus` (включая `module.registered`, `module.started`, `module.stopped`, `module.failed`, `capability.registered`, `capability.unavailable`). В шапке UI отображается статус подключения («связь жива» / «связь потеряна»).
- **Экраны:** «Обзор платформы» (`/status`, `/api/diagnostics/health`, `/api/capabilities`, `journal.query@1`), «Направления», «Модули» и карточка «Модуль», «Возможности» (`POST /api/capabilities/invoke`), «Журнал» (`journal.query@1`, `journal.record@1`). Подробности — `docs/UI.md`.

## 11. Плагинная архитектура (Волна D)
- **Модель хоста (D.1):** сервер `Main` (`3101`) является хостом плагинов. Модуль представляет собой каталог `modules/<id>/` (`manifest.json`, `contracts/`, `src/`, `tests/`). Каркас обнаруживает, проверяет, загружает, регистрирует и запускает новые модули автоматически без изменения кода `Main` и без пересборки ядра.
- **Формат манифеста (D.2):** расширен опциональными полями `direction`, `lifecycle`, `requires` (`{ address, optional? }`), `requiresPersistence`, а `provides` принимает как `{ name, version }`, так и `{ address, contract }`. Спецификация — `docs/MODULE-FORMAT.md` и `schemas/module-manifest.schema.json`.
- **Таблица направлений (D.3):** `core/direction-registry/` (привязки вынесены в декларативный `config/directions.json`, чтобы в `core/` не появлялись доменные слова `CI-1`): `agents → runtime`, `models → runtime`, `tools → runtime`, `orchestration → runtime`, `knowledge → main`, `memory → hub`, `journal → main`.
- **Обнаружение и перезагрузка (D.4, D.6):** `ModuleWatcher` (`core/module-loader/watcher.ts`) сканирует `pluginsDirectory` (`./modules` в `config/bootstrap.example.json`) при старте и отслеживает изменения на диске. Новые модули регистрируются и запускаются автоматически; изменение существующего модуля помечается (`pendingReload`), а перезагрузка выполняется только по явной команде (`POST /api/modules/:id/reload`). Удаление каталога останавливает модуль и снимает его с регистрации.
- **Динамическая загрузка и проверки (D.5, D.7, D.8):** `ModuleLoader` (`core/module-loader/loader.ts`) поддерживает три режима изоляции: динамический `import()` (`shared`), `WorkerIsolatedAdapter` (`worker`) и `ProcessIsolatedAdapter` (`process`). Перед активацией проверяются: (1) SemVer-совместимость `apiVersion` с хостом (`checkContractCompatibility`), (2) декларативные `permissions` (deny-by-default для опасных/неизвестных прав и обхода путей), (3) наличие всех требуемых методов `lifecycle` и регистрация обработчиков для всех объявленных `provides` capabilities.
- **HTTP API и UI (D.9, D.10):** эндпоинты `/api/directions*`, `/api/modules*` и `POST /api/modules/upload` (два этапа: проверка/превью при `confirm: false` и установка при `confirm: true`) интегрированы с экранами «Направления», «Модули» и «Модуль» в `/ui/`. Подробности — `docs/PLUGIN-ARCHITECTURE.md`.


