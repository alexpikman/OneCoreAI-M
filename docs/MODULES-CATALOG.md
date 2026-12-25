# Каталог модулей OneCoreAI-M

Все доменные модули расположены в `modules/<id>/`, описываются контрактами в `contracts/` и взаимодействуют исключительно через `CapabilityRegistry` и `EventBus` (без прямых межмодульных импортов — инвариант CI-2).

| № | Модуль | Контракт | Назначение | Ключевые Capabilities |
|---|---|---|---|---|
| 1 | `system.diagnostics` | встроенный | Диагностика основного сервера Main | `system.diagnostics@1` |
| 2 | `journal` | `journal_record@1`, `journal_query@1` | Неизменяемый журнал действий и событий | `journal.record@1`, `journal.query@1` |
| 3 | `permissions` | `permissions@1` | Политики доступа, аудит и Approval Tickets | `permissions.policy.get@1`, `permissions.policy.set@1`, `permissions.approval.*@1`, `permissions.audit@1` |
| 4 | `models` | `models@1` | Единый реестр облачных/локальных провайдеров и моделей, маршрутизатор, тест соединений | `models.providers.list@1`, `models.registry.list@1`, `models.provider.{upsert,delete}@1`, `models.model.{upsert,delete,toggle}@1`, `models.test@1`, `models.route@1`, `models.chat@1` |
| 5 | `local-runtime` | `local-runtime@1` | Локальные GGUF-модели, папки, CPU/RAM/GPU probe, OOM Guard и 2 профиля рантаймов | `local-runtime.status@1`, `local-runtime.hardware@1`, `local-runtime.folders.{list,set}@1`, `local-runtime.models.{scan,estimate,load,unload}@1`, `local-runtime.runtimes.{list,select,configure}@1` |
| 6 | `memory` | `memory@1` | 6 уровней памяти агентов и продвижение записей | `memory.list@1`, `memory.save@1`, `memory.promote@1`, `memory.delete@1` |
| 7 | `knowledge` | `knowledge@1` | База знаний с подтверждением документов | `knowledge.list@1`, `knowledge.upsert@1`, `knowledge.approve@1` |
| 8 | `skills` | `skills@1` | Импорт и управление навыками `SKILL.md` | `skills.list@1`, `skills.import-md@1`, `skills.toggle@1` |
| 9 | `integrations` | `integrations@1` | Реестр и инспекция MCP-серверов | `integrations.list@1`, `integrations.register@1`, `integrations.toggle@1`, `integrations.inspect@1` |
| 10 | `interaction` | `interaction@1` | Уведомления, голос и системные промпты | `interaction.notifications@1`, `interaction.ack@1`, `interaction.voice.{get,update}@1`, `interaction.prompts@1` |
| 11 | `tools` | `tools@1` | Реестр и безопасное исполнение инструментов | `tools.list@1`, `tools.execute@1` |
| 12 | `context` | `context@1` | Context Builder (дедупликация, память, знания, бюджет токенов) | `context.build@1` |
| 13 | `agents` | `agents@1` | Реестр и жизненный цикл AI-агентов | `agents.list@1`, `agents.create@1`, `agents.lifecycle@1`, `agents.execute@1` |
| 14 | `tasks` | `tasks@1` | Очередь и отслеживание фоновых задач | `tasks.list@1`, `tasks.create@1`, `tasks.cancel@1` |
| 15 | `evaluation` | `evaluation@1` | Оценка качества и сводные метрики | `evaluation.summary@1`, `evaluation.run@1` |
| 16 | `orchestrator` | `orchestrator@1` | Планирование и выполнение DAG-сценариев | `orchestrator.runs@1`, `orchestrator.plan@1`, `orchestrator.run@1`, `orchestrator.cancel@1` |
| 17 | `scheduler` | `scheduler@1` | Планировщик регулярных задач | `scheduler.list@1`, `scheduler.create@1`, `scheduler.pause@1`, `scheduler.resume@1`, `scheduler.trigger@1` |
