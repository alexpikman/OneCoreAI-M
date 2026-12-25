# Отчёт по полному аудиту системы OneCoreAI-M

Дата: 2026-12-24  
Охват: `core/`, `contracts/`, `modules/`, `servers/hub/`, `servers/main/`, `servers/builder/`, `servers/runtime/`, `config/`, `.env.example`, `tests/`.

## 1. Сводка состояния

- Архитектурные инварианты CI-1..CI-8 соблюдены:
  - `core/` не содержит доменных слов и не импортирует `modules/` или `servers/`.
  - Прямых межмодульных импортов внутри `modules/` нет — взаимодействие идёт через контракты и `CapabilityRegistry`.
  - Модуль `modules/journal/` не изменялся.
- Базовый набор тестов проходит: `136/136` + `4/4` (менеджер сервисов).
- Все встроенные модули (теперь **17/17** вместе с `local-runtime`) загружаются и работают в статусе `running`.

## 2. Найденные неисправности, риски и недоделки

| # | Серьёзность | Область | Проблема | Решение |
|---|---|---|---|---|
| 1 | Высокая | `servers/main/server.ts` | `DELETE /api/diagnostics/server-console` и `DELETE /api/diagnostics/events` не проверяли доверенный источник (`isTrustedBrowserRequest`), в отличие от остальных изменяющих маршрутов. | Добавлена проверка `isTrustedBrowserRequest` на оба маршрута (CSRF/Origin guard). |
| 2 | Высокая | `servers/runtime/server.ts` | Сервис Runtime (:3103) представлял собой минимальную заглушку на 75 строк (`/health`, `/process`, `/api/sync`, `/api/events`) без поддержки структур развёртывания, hardware probe и оценки ресурсов. | Реализованы эндпоинты `/api/runtime/hardware`, `/api/runtime/profiles`, `/api/runtime/instances`, `/api/runtime/estimate` и Sync API обработчики `onecore.runtime` (`hardware`, `profiles`, `estimate`). |
| 3 | Высокая | `modules/models/`, `contracts/models@1.ts` | Жёстко зашитый список из 4 провайдеров (`gemini`, `openai`, `anthropic`, `local`) и статических моделей: нельзя было подключать свои облачные/локальные эндпоинты, пополнять список моделей, тестировать соединение или связываться с локальным рантаймом. | Расширен контракт `contracts/models@1.ts`, добавлено хранение `customProviders` и `customModels`, реализованы `models.registry.list@1`, `models.provider.upsert@1`, `models.provider.delete@1`, `models.model.upsert@1`, `models.model.delete@1`, `models.model.toggle@1`, `models.test@1`. Секреты в UI не хранятся — только имя ENV переменной. |
| 4 | Средняя | `servers/main/workspace.ts`, `servers/main/server.ts` | Дублировался жёсткий `VALID_PROVIDERS` / `validProviders` (`Set` из 4 элементов), из-за чего пользовательские провайдеры сбрасывались на `gemini` или игнорировались в `/api/workspace/chat`. | `ProviderId` расширен, добавлена санитизация идентификаторов; `GET/PUT /api/workspace/config` возвращает объединённый реестр из `models.registry.list@1`. |
| 5 | Высокая | Экосистема локальных моделей | Отсутствовал модуль управления локальными GGUF-моделями, настройка папок сканирования, детекция GPU/RAM и защита от исчерпания памяти (OOM freeze). | Создан модуль `modules/local-runtime/` + контракт `contracts/local-runtime@1.ts` с парсером заголовков GGUF, детекцией CPU/RAM/GPU (`nvidia-smi` / `/dev/dri`), расчётом веса + KV-кэша и двумя структурами развёртывания (`embedded-local` и `isolated-cluster`). |
| 6 | Средняя | `servers/main/chat.ts` | В хелпере `el()` атрибуты со значением `undefined`/`false` записывались как строки (`selected="undefined"`), из-за чего в `<select>` могли выделяться неверные `<option>`. | Исправлен `el()`: атрибуты со значениями `undefined`, `null`, `false` пропускаются. |
| 7 | Низкая | Навигация (`home.ts`, `agents-page.ts`, `journal-page.ts`) | В шапках и подвале отсутствовали ссылки на интерактивную дорожную карту `/roadmap`, а в подвале главной — на `/agents`. | Добавлены ссылки в верхнюю навигацию и футер. |
| 8 | Низкая | `.env.example`, `docs/` | Отсутствовали переменные конфигурации локальных рантаймов и папок GGUF, не хватало полного комплекта документации и живой дорожной карты. | Обновлён `.env.example`, создан комплект документов в `docs/` и страница `/roadmap`. |

## 3. Проверенные ранее исправления (модульная перезагрузка)

- `core/module-loader/watcher.ts`: атомарный `reloadModule()` сначала валидирует и загружает замену, и только потом снимает старый модуль из реестра.
- `servers/main/server.ts`: встроенные модули перезагружаются через `stopModule` + `startModule`, а не через файловый watcher плагинов.
- `servers/main/index.ts`: подключён `createEcosystemAdapters()` с передачей `toolsModule` и `tasksModule`.

## 4. Рекомендации по дальнейшему развитию

1. Подключить реальный GPU-хост с установленным `llama-server` и задать `RUNTIME_CLUSTER_URL`.
2. Реализовать потоковую выдачу токенов (SSE streaming) в `/api/workspace/chat`.
3. Добавить автоматический замер скорости генерации (`tok/s`) для подбора квантования под конкретный ПК.
