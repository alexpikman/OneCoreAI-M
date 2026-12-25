# Справочник API OneCoreAI-M

Все изменяющие запросы из браузера защищены проверкой источника (`Origin` / `Referer`). Внешние клиенты при включённом `ONECORE_API_TOKEN` передают заголовок `Authorization: Bearer <token>`.

## 1. Основные страницы (Main `:3101`)
- `GET /` — единый портал среды
- `GET /chat` — рабочая зона чата с большими модальными настройками для всех 9 пунктов левого меню
- `GET /studio/` — прокси к OneCore Studio (Builder `:3102`)
- `GET /ui/` — Control Center (React SPA)
- `GET /journal` — единый журнал и консоль сервера
- `GET /agents` — панель экосистемы AI-агентов
- `GET /roadmap` — интерактивная самоотслеживаемая дорожная карта
- `GET /diagnostics` — техническая диагностика

## 2. Дорожная карта (`/api/roadmap`)
- `GET /api/roadmap` — автоматический расчёт прогресса проекта по модулям, Capabilities, контрактам, контурам, GGUF/рантаймам, документации и тестам.
- `POST /api/roadmap/notes` — сохранение заметки или ручного статуса вехи (`{ itemId, note, statusOverride? }`).

## 3. Унифицированный реестр моделей и провайдеров (`/api/ecosystem/models/*`)
- `GET /api/ecosystem/models/registry` — полный список встроенных и пользовательских провайдеров, объединённый каталог моделей и правила маршрутизации.
- `POST /api/ecosystem/models/provider/upsert` — добавить или обновить облачный/локальный провайдер (поле `envVar` принимает только **имя** переменной окружения, не секрет).
- `POST /api/ecosystem/models/provider/delete` — удалить пользовательского провайдера (`{ id }`).
- `POST /api/ecosystem/models/model/upsert` — добавить или обновить модель (`{ providerId, name, kind?, profile?, contextLength?, quantization?, runtimeProfile?, ggufPath? }`).
- `POST /api/ecosystem/models/model/delete` — удалить пользовательскую модель (`{ id }`).
- `POST /api/ecosystem/models/model/toggle` — включить/выключить модель (`{ id, enabled }`).
- `POST /api/ecosystem/models/test` — проверить доступность провайдера/эндпоинта (`{ providerId, model? }`).
- `POST /api/ecosystem/models/route` — протестировать маршрутизацию `models.route@1`.

## 4. Локальный рантайм GGUF и защита ресурсов (`/api/ecosystem/runtime/*`)
- `GET /api/ecosystem/runtime/status` — снимок железа, обоих профилей рантайма, папок, найденных GGUF и активных инстансов.
- `GET /api/ecosystem/runtime/hardware` — текущий CPU, RAM, резерв ОС, GPU/VRAM, `llama-server` / `ollama`.
- `GET /api/ecosystem/runtime/folders` — список настроенных GGUF-папок и найденных моделей.
- `POST /api/ecosystem/runtime/folders` — `{ action: 'add' | 'remove', path, label? }` или `{ folders: [...] }`.
- `POST /api/ecosystem/runtime/scan` — принудительно пересканировать все папки GGUF.
- `POST /api/ecosystem/runtime/estimate` — расчёт потребления RAM/VRAM и вердикт (`fit | tight | cpu-offload | blocked`).
- `POST /api/ecosystem/runtime/load` — загрузить модель с проверкой OOM Guard.
- `POST /api/ecosystem/runtime/unload` — выгрузить инстанс (`{ instanceId }` / `{ modelId }` / `{ all: true }`).
- `GET /api/ecosystem/runtime/runtimes` — список двух профилей (`embedded-local`, `isolated-cluster`).
- `POST /api/ecosystem/runtime/select` — переключить активный профиль (`{ profileId }`).
- `POST /api/ecosystem/runtime/configure` — настроить резерв RAM/VRAM, автоблокировку, эндпоинты и параллелизм.

## 5. Изолированный сервис Runtime (`:3103`)
- `GET /health` — статус сервиса и активный профиль (`embedded-local` / `isolated-cluster`).
- `GET /process` — телеметрия процесса.
- `GET /api/runtime/hardware` — снимок железа на узле Runtime.
- `GET /api/runtime/profiles` — описание двух архитектур развёртывания.
- `GET /api/runtime/instances` — список активных слотов на узле Runtime.
- `POST /api/runtime/estimate` — удалённая оценка совместимости модели.
- `POST /api/sync` — контракты `onecore.runtime` (`hardware`, `profiles`, `estimate`).

## 6. Модули, диагностика и рабочая зона
- `GET /api/modules`, `POST /api/modules/:id/{start,stop,reload}`, `DELETE /api/modules/:id`
- `GET /api/capabilities`, `POST /api/capabilities/invoke`
- `GET /api/workspace/config`, `PUT /api/workspace/config`, `POST /api/workspace/chat`
- `GET /api/diagnostics/processes`, `GET /api/diagnostics/logs`, `GET /api/diagnostics/events`, `DELETE /api/diagnostics/events` (Origin-protected), `GET /api/diagnostics/server-console`, `DELETE /api/diagnostics/server-console` (Origin-protected)
