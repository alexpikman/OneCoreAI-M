# Плагинная архитектура OneCoreAI-M

В OneCoreAI-M сервер **Main** (`3101`) выступает единым хостом плагинов, а модули оформляются как изолированные каталоги в `modules/<id>/`.

## 1. Принципы

1. **Единые системные механизмы:** обнаружение и загрузка плагинов работают напрямую поверх существующих `ModuleRegistry`, `CapabilityRegistry`, `EventBus`, `ConfigProvider`, `StateStore` и `BootstrapHost`. Параллельных реестров или отдельных серверов нет.
2. **Каркас не знает домена:** в `core/` отсутствуют доменные термины и прямые импорты модулей. Таблица направлений хранится декларативно в `config/directions.json`.
3. **Модули общаются только через контракты:** вызовы идут через `CapabilityRegistry` (с `CircuitBreaker`, `timeoutMs` и `PolicyGate`) и события `EventBus`.

## 2. Таблица «направление → процесс» (`DirectionRegistry`)

Реализация: `core/direction-registry/direction-registry.ts`, конфигурация по умолчанию: `config/directions.json`.

| Направление | Целевой контур | Назначение |
| --- | --- | --- |
| `agents` | `runtime` | Ролевые агенты и исполнители сценариев |
| `models` | `runtime` | Провайдеры моделей и маршрутизация |
| `tools` | `runtime` | Инструменты и прикладные действия |
| `orchestration` | `runtime` | Координация и диагностика |
| `knowledge` | `main` | Базы знаний и справочники |
| `memory` | `hub` | Долговременный и сессионный контекст |
| `journal` | `main` | Аудит и журнал событий |

## 3. Обнаружение и жизненный цикл плагина

1. **Сканирование и наблюдение (`core/module-loader/watcher.ts`):**
   - `ModuleWatcher` сканирует каталог `pluginsDirectory` (по умолчанию `./modules` в `config/bootstrap.example.json`) при запуске и отслеживает изменения через `fs.watch`.
   - При появлении нового каталога `<id>/manifest.json` выполняется автоматическая загрузка, регистрация и запуск без перезапуска `Main`.
   - При изменении уже загруженного модуля выставляется флаг ожидания перезагрузки (`pendingReload`), но **тихой перезагрузки не происходит** — она запускается только явной командой (`POST /api/modules/:id/reload` или `watcher.reloadModule(id)`).
   - При удалении каталога модуль корректно останавливается и снимается с регистрации.
2. **Динамическая загрузка и проверки (`core/module-loader/loader.ts`):**
   - Валидация схемы манифеста (`core/manifest/validate.ts`) и совпадения `manifest.id` с именем каталога.
   - Проверка SemVer-совместимости `manifest.apiVersion` с версией хоста (`checkContractCompatibility`) — несовместимый `MAJOR` или завышенный `MINOR` блокируют загрузку с явной ошибкой.
   - Декларативная проверка `manifest.permissions` по политике безопасности — недопустимые или опасные права отклоняются до выполнения кода.
   - Загрузка кода: динамический `import()` для `shared`, `WorkerIsolatedAdapter` для `worker`, `ProcessIsolatedAdapter` для `process`.
   - Проверка наличия всех объявленных методов `lifecycle` (`init`, `start`, `stop`, `health`, опционально `recover`) и регистрации обработчиков для всех `provides` capabilities.
3. **События в реальном времени:**
   - `BootstrapHost` публикует события `module.registered`, `module.started`, `module.stopped`, `module.failed`, `capability.registered`, `capability.unavailable` в `EventBus`.
   - `Main` транслирует их по SSE (`GET /api/events/stream`) в веб-интерфейс `/ui/`.

## 4. Управление через HTTP API и UI

`Main` предоставляет маршруты (защищены `ONECORE_API_TOKEN`, если задан):

- `GET /api/directions`, `GET /api/directions/:direction/modules`
- `GET /api/modules`, `GET /api/modules/:id`
- `POST /api/modules/upload` (два шага: `confirm: false` для проверки и превью возможностей/прав, `confirm: true` для установки на диск и регистрации)
- `POST /api/modules/:id/start`, `POST /api/modules/:id/stop`, `POST /api/modules/:id/reload`
- `DELETE /api/modules/:id`

Подробный формат файлов плагина описан в [MODULE-FORMAT.md](MODULE-FORMAT.md).
