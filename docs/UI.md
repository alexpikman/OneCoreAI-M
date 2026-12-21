# Веб-интерфейс OneCoreAI-M (`/ui/`)

Встроенный веб-интерфейс платформы построен на **React 19 + TypeScript + Vite + Tailwind CSS v4** и поставляется как статические ресурсы внутри сервера `Main` (`servers/main/static/`). Отдельный HTTP-сервер для UI не создаётся.

## Сборка и запуск

```bash
# Установка зависимостей UI (один раз)
npm --prefix ui install --no-audit --no-fund

# Сборка статического бандла в servers/main/static/
npm run build:ui

# Запуск платформы (Main отдаёт UI по адресу /ui/)
npm run dev
```

После запуска:
- Интерфейс доступен по адресу `http://127.0.0.1:3101/ui/` (при обращении к `/ui` выполняется редирект `302` на `/ui/`).
- В контейнере превью `Preview Proxy` проксирует `http://127.0.0.1:3000/ui/` на `Main :3101`.
- Существующая диагностическая страница на `GET /` сохраняется без изменений.

## Авторизация и безопасность

- Статическая оболочка (`/ui/`, JS/CSS/шрифты) отдаётся без токена, чтобы пользователь мог открыть интерфейс.
- Все запросы к `/status`, `/api/diagnostics/health`, `/api/capabilities` и `/api/capabilities/invoke` по-прежнему защищаются `ONECORE_API_TOKEN`, если переменная окружения задана.
- При ответе `401` интерфейс предлагает ввести `ONECORE_API_TOKEN` в модальном окне (значок ключа в верхней панели). Токен сохраняется только в `localStorage` браузера и передаётся в заголовке `Authorization: Bearer <token>`.
- Раздача статики (`servers/main/static-ui.ts`) защищена от path traversal (`..`, обратные слэши, нуль-байты, выход за пределы каталога `servers/main/static/`).

## Экраны интерфейса

1. **Обзор платформы** (`ui/src/pages/Overview.tsx`)
   - Карточки статуса 4 серверных контуров (`Main :3101`, `HUB :3100`, `Builder :3102`, `Runtime :3103`) из `GET /status` и `GET /health`.
   - Таблица модулей с метриками из `GET /api/diagnostics/health` (вызовы, ошибки, средняя задержка).
   - Список возможностей из `GET /api/capabilities` с быстрым переходом к вызову.
   - Последние 10 записей журнала через `journal.query@1`.
2. **Журнал** (`ui/src/pages/Journal.tsx`)
   - Фильтры по `moduleId`, `action`, `severity` (`info`/`warning`/`error`), `correlationId`, диапазону времени (`from`/`to`).
   - Раскрываемые строки с `recordId`, `correlationId`, `causationId` и JSON `payload`.
   - Пагинация (`25`/`50`/`100` на страницу) и форма добавления записи через `journal.record@1`.
3. **Возможности** (`ui/src/pages/Capabilities.tsx`)
   - Поиск по адресу, модулю-провайдеру и контракту.
   - Форма ручного вызова `POST /api/capabilities/invoke` с JSON-редактором payload, шаблонами для `journal.record@1` и `journal.query@1`, отображением результата и локальной историей вызовов (`localStorage`).

## Разработка UI

Для локальной hot-reload разработки интерфейса при запущенном `Main` на `:3101`:

```bash
npm --prefix ui run dev
```

`ui/vite.config.ts` проксирует `/api`, `/status` и `/health` на `http://127.0.0.1:3101`.
