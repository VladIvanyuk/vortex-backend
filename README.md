# VORTEX Backend

Модульный монолит на NestJS 11 и TypeScript 5.9. NestJS работает локально на Node.js 22.18.0, PostgreSQL 18 — в Docker Compose. Prisma CLI, Client и адаптер pg закреплены на версии 7.10.1.

## Первый запуск

Установите Node.js с npm и запустите Docker Desktop с Linux-контейнерами. Все команды выполняйте из корня бэкенда.

Если локального `.env` ещё нет, создайте его на основе `.env.example` со случайным паролем. Команда не перезаписывает существующий файл.

```sh
node -e "const fs=require('node:fs'); fs.writeFileSync('.env',fs.readFileSync('.env.example','utf8').replace('POSTGRES_PASSWORD=', 'POSTGRES_PASSWORD='+require('node:crypto').randomBytes(32).toString('hex')),{flag:'wx'})"
npm ci
npm run db:up
npm run start:dev
```

При установке зависимостей автоматически генерируется Prisma Client. Для повторного запуска достаточно `npm run db:up` и `npm run start:dev` в отдельном от фронтенда терминале.

## Подключение

- [Готовность API](http://localhost:3001/api/v1/health) проверяет PostgreSQL запросом `SELECT 1`. При успехе ответ — HTTP 200 и `{"status":"ok","database":"up"}`, при ошибке — HTTP 503 и `{"status":"error","database":"down"}`.
- [Swagger UI](http://localhost:3001/api/docs) и [OpenAPI JSON](http://localhost:3001/api/docs-json) доступны только при `NODE_ENV=development`.
- Порт API задаёт `PORT`, разрешённый источник CORS — `FRONTEND_ORIGIN` (по умолчанию `http://localhost:3000`).
- PostgreSQL доступен на `127.0.0.1:5432`. При конфликте порта измените `POSTGRES_PORT` и повторите `npm run db:up`. Prisma CLI и API собирают строку подключения из одних и тех же переменных `POSTGRES_*`.
- База и пользователь по умолчанию — `vortex`. PostgreSQL применяет начальные реквизиты при создании пустого тома. Сохраните локальный пароль. Изменение `.env` не меняет пароль в существующей базе.

## База данных

| Команда | Действие |
| --- | --- |
| `npm run db:up` | Запуск с ожиданием готовности |
| `npm run db:down` | Остановка с сохранением тома postgres_data |
| `npm run db:logs` | Просмотр логов PostgreSQL |
| `npm run db:studio` | Открытие Prisma Studio |
| `npm run db:validate` | Проверка схемы |
| `npm run db:generate` | Обновление Prisma Client |
| `npm run db:migrate -- --name <имя>` | Создание и применение миграции в разработке |
| `npm run db:deploy` | Применение готовых миграций |

На первом этапе предметных моделей и миграций нет. При изменении схемы проверьте SQL миграции и повторно сгенерируйте клиент.

## Проверки и сборка

`npm run check` последовательно запускает проверку форматирования, ESLint, проверку типов и схемы Prisma, модульные и e2e-тесты и сборку. Отдельные команды можно запускать по мере работы.

```sh
npm run format:check
npm run lint
npm run typecheck
npm run db:validate
npm test
npm run test:e2e
npm run build
npm run start:prod
```

Храните тесты в папке `tests/` соответствующего модуля. Команда `npm test` запускает модульные тесты `*.test.ts`, исключая `*.e2e.test.ts`. Последние запускаются отдельно через `npm run test:e2e`. Для полного прогона нужен PostgreSQL, поскольку проверка здоровья обращается к базе.

В [nest-cli.json](nest-cli.json) отключено автоматическое создание шаблонов тестов рядом с исходниками. Для нового сервиса добавляйте тест сразу в `tests/`, например `src/modules/health/tests/health.service.test.ts`. Если явно указать `--spec`, CLI создаст файл с суффиксом `.test.ts` рядом с сервисом. Перенесите его в `tests/` и обновите относительные импорты, чтобы Jest нашёл тест.

Чтобы проверить только конфликты регистрации с подменой Prisma, выполните `npm run test:e2e -- --runTestsByPath src/modules/auth/tests/register-conflict.e2e.test.ts`.

Для форматирования используйте `npm run format`. Jest использует флаг Node.js `--experimental-vm-modules` для загрузки Prisma и может выводить предупреждение.

Команда `start:prod` запускает собранный JavaScript. Для производственного режима задайте `NODE_ENV=production` в окружении процесса до запуска.

## Pre-commit

Один раз для каждого клона выполните из корня бэкенда `git config --local core.hooksPath .githooks`. Git будет запускать `npm run check` перед коммитом и остановит коммит при первой ошибке. Проверки читают текущее рабочее дерево. Команда `git hook run pre-commit` запускает тот же хук вручную.

Перед коммитом подготовьте локальный `.env` по инструкции выше и запустите PostgreSQL через `npm run db:up`, чтобы e2e-тесты могли подключиться к базе.

При добавлении файла хука в Git задайте ему исполняемый режим командой `git add --chmod=+x -- .githooks/pre-commit`. Режим сохранится в коммите и будет доступен в новых клонах.
