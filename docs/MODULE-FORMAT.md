# Формат модуля-плагина (`modules/<id>/`)

Модуль в **OneCoreAI-M** оформляется как самостоятельный каталог в `modules/<id>/`. Каркас (`Main` + `ModuleWatcher` + `ModuleLoader`) обнаруживает, валидирует, загружает и регистрирует такой каталог автоматически без изменения кода самого каркаса.

## 1. Структура каталога

```text
modules/<module-id>/
  manifest.json          # обязательно; поле id должно совпадать с именем каталога
  contracts/             # рекомендуется/обязательно при объявлении capabilities
    <address>.ts
  src/
    index.js             # точка входа (также поддерживаются src/index.mjs, index.js, index.mjs)
    config.js            # опционально
    store.js             # опционально
  data/                  # опционально, локальные данные модуля
  tests/                 # рекомендуется для проверки модуля
    <module-id>.test.ts
```

> В runtime `ModuleLoader` загружает скомпилированный JavaScript (`src/index.js`, `src/index.mjs`, `index.js` или `index.mjs`) через динамический `import()`, `Worker` или `fork()`.

## 2. Манифест (`manifest.json`)

```json
{
  "id": "knowledge-base",
  "version": "1.0.0",
  "apiVersion": "1.0.0",
  "direction": "knowledge",
  "name": "Knowledge Base",
  "description": "Индексация и поиск по базе знаний",
  "lifecycle": ["init", "start", "stop", "health"],
  "provides": [
    { "address": "knowledge.query@1", "contract": "contracts/knowledge_query@1" }
  ],
  "requires": [
    { "address": "state.store@1", "optional": true }
  ],
  "resources": {
    "isolation": "shared",
    "memoryMb": 128
  },
  "permissions": ["fs.read:data/", "fs.write:data/"],
  "requiresPersistence": false
}
```

### Поля манифеста

| Поле | Обязательно | Описание |
| --- | --- | --- |
| `id` | Да | Уникальный идентификатор (`^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$`), совпадает с именем каталога |
| `version` | Да | SemVer-версия модуля |
| `apiVersion` | Да | SemVer-версия API каркаса (`1.0.0`); проверяется при загрузке |
| `direction` | Опционально | Одно из 7 направлений: `agents`, `models`, `tools`, `orchestration`, `knowledge`, `memory`, `journal` |
| `name` | Да | Человекочитаемое имя (1..120 символов) |
| `description` | Да | Описание модуля (до 2000 символов) |
| `lifecycle` | Опционально | Реализуемые хуки из `init`, `start`, `stop`, `health`, `recover` |
| `provides` | Да | Массив `{ address, contract }` (например `knowledge.query@1`) или `{ name, version }` |
| `requires` | Опционально | Массив требуемых capabilities `{ address, optional? }` |
| `dependencies` / `consumes` | Опционально | Зависимости по `id` модуля и контрактам |
| `publishes` / `subscribes` | Опционально | События шины `EventBus` |
| `permissions` | Да | Массив уникальных строк прав (см. ниже) |
| `requiresPersistence` | Опционально | `true`, если модулю требуется персистентный `StateStore` |
| `resources` | Да | `{ isolation: "shared" | "worker" | "process", memoryMb: integer >= 1, worker?: boolean }` |

## 3. Точка входа (`src/index.js`)

### Режим `isolation: "shared"`

Модуль может экспортировать `createAdapter()`, `default` (класс или объект адаптера) либо сам набор функций модуля. Обязательные методы: `init(ctx)`, `start()`, `stop()`, `health()` (а также `recover(state)`, если указан в `lifecycle`).

```js
export default {
  init(ctx) {
    ctx.capabilities.registerHandler('knowledge.query@1', ctx.moduleId, async (payload) => {
      return { ok: true, query: payload };
    });
    return { ok: true };
  },
  start() {
    return { ok: true };
  },
  stop() {
    return { ok: true };
  },
  health() {
    return { state: 'healthy', checkedAt: new Date().toISOString() };
  },
};
```

Все объявленные в `provides` адреса должны быть зарегистрированы на `ctx.capabilities` (или в свойстве `handlers` адаптера) в течение `init(ctx)` — иначе загрузка завершится явной ошибкой контракта.

### Режимы `isolation: "worker"` и `"process"`

Точка входа запускается в `node:worker_threads` (`parentPort`) или через `node:child_process#fork` (`process.on('message')`) и отвечает на сообщения `{ id, op, moduleId, address, payload }` форматом `{ id, ok, value?, error? }` для операций `init`, `start`, `stop`, `health`, `invoke`. `BootstrapHost` автоматически проксирует вызовы объявленных `provides` на IPC адаптера.

## 4. Политика разрешений (`permissions`)

При загрузке `ModuleLoader` проверяет каждую строку в `permissions` (deny-by-default):

- Разрешены:
  - `fs.read:<относительный-путь>`, `fs.write:<относительный-путь>` (без `..`, `/`, `\`, нуль-байтов);
  - `events.publish`, `events.subscribe`, `events.publish:<scope>`, `events.subscribe:<scope>`, `events.*`;
  - `capabilities.invoke`, `capabilities.invoke:<scope>`, `capabilities.*`;
  - `state.read`, `state.write`;
  - `net.fetch:<host>`.
- Запрещены: `*`, `process.*`, `system.*`, `fs.read:../...`, неизвестные пространства имён.
