# VORTEX Backend

Модульный монолит на NestJS 11 и TypeScript 5.9. NestJS работает локально на Node.js 22.18.0, PostgreSQL 18 — в Docker Compose. Prisma CLI, Client и адаптер pg закреплены на версии 7.10.1.

## Первый запуск

Установите Node.js с npm и запустите Docker Desktop с Linux-контейнерами. Все команды выполняйте из корня бэкенда.

Если локального `.env` ещё нет, создайте его на основе `.env.example` со случайным паролем. Команда не перезаписывает существующий файл.

```sh
node -e "const fs=require('node:fs'); fs.writeFileSync('.env',fs.readFileSync('.env.example','utf8').replace('POSTGRES_PASSWORD=', 'POSTGRES_PASSWORD='+require('node:crypto').randomBytes(32).toString('hex')),{flag:'wx'})"
npm ci
npm run db:up
npm run db:deploy
docker compose up -d mailpit
npm run start:dev
```

При установке зависимостей Prisma генерирует клиент. `db:up` запускает только PostgreSQL. `db:deploy` применяет готовые миграции к базе из `.env`. Перед запуском убедитесь, что выбрана локальная база. После получения новых миграций повторите `npm run db:deploy` и `npm run db:generate`.

Для повторного запуска выполните `docker compose up -d --wait` и `npm run start:dev`. Compose запустит оба сервиса в фоне. Для остановки нажмите Ctrl+C и выполните `npm run db:down`. Том PostgreSQL сохранится. Письма Mailpit при удалении контейнера теряются.

## Подключение

- [Готовность API](http://localhost:3001/api/v1/health) проверяет PostgreSQL запросом `SELECT 1`. При успехе ответ — HTTP 200 и `{"status":"ok","database":"up"}`, при ошибке — HTTP 503 и `{"status":"error","database":"down"}`.
- [Swagger UI](http://localhost:3001/api/docs) и [OpenAPI JSON](http://localhost:3001/api/docs-json) доступны только при `NODE_ENV=development`.
- Порт API задаёт `PORT`, разрешённый источник CORS — `FRONTEND_ORIGIN` (по умолчанию `http://localhost:3000`).
- PostgreSQL доступен на `127.0.0.1:5432`. При конфликте порта измените `POSTGRES_PORT` и повторите `npm run db:up`. Prisma CLI и API собирают строку подключения из одних и тех же переменных `POSTGRES_*`.
- База и пользователь по умолчанию — `vortex`. PostgreSQL применяет начальные реквизиты при создании пустого тома. Сохраните локальный пароль. Изменение `.env` не меняет пароль в существующей базе.

## Авторизация

Глобальный `SessionGuard` требует действующую сессию для каждого метода контроллера. Для гостевого доступа поставьте `@Public()` на конкретный метод. Метка пропускает проверку сессии и не заполняет `request.user`. Остальные проверки, включая `OriginGuard`, продолжают действовать.

Для локальной почты используйте параметры SMTP из [.env.example](.env.example). Mailpit принимает письма на `127.0.0.1:1025`. Откройте [входящие](http://127.0.0.1:8025) после регистрации. Ссылки в письмах ведут на `FRONTEND_ORIGIN`.

- `POST /api/v1/auth/register` создаёт аккаунт и токен подтверждения. При сбое SMTP аккаунт сохраняется и сервер всё равно возвращает 201. При конфликте почты или никнейма возвращается 409.
- `POST /api/v1/auth/verify-email` принимает одноразовый токен из ссылки. Срок действия — 24 часа. Успех возвращает 204, повтор или недействительный токен — 400.
- `POST /api/v1/auth/login` требует точного совпадения заголовка `Origin` с `FRONTEND_ORIGIN`. В CLI передайте заголовок явно. Отсутствующий или чужой источник даёт 403 до проверки полей. У Swagger на порту 3001 другой источник.
- Неверные данные дают 401 (`INVALID_CREDENTIALS`), верный пароль при неподтверждённой почте — 403 (`EMAIL_NOT_VERIFIED`). При успехе сервер возвращает 204 и HttpOnly cookie `vortex_session`. Новая сессия заменяет предыдущую и действует 24 часа.
- `GET /api/v1/auth/me` принимает cookie `vortex_session` и возвращает 200 с полями `id`, `email` и `nickname`. Ответ не кешируется, срок сессии не меняется. При отсутствии действующей сессии сервер возвращает 401 (`UNAUTHORIZED`), при сбое БД — 500. В браузере передавайте cookie через `withCredentials: true`.
- `POST /api/v1/auth/logout` без тела с тем же `Origin` завершает сессию по cookie `vortex_session`. Ответ 204 очищает cookie даже при отсутствии сессии. Старый токен не отзывает новую сессию. При отсутствующем или чужом Origin (403) и сбое хранилища (500) сервер не очищает cookie.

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

[Схема Prisma](prisma/schema.prisma) содержит аккаунты `User`, токены подтверждения `EmailVerificationToken` и сессии `Session`. Для каждого аккаунта хранится не более одной записи каждого типа токена. В БД сохраняются только хеши токенов. История изменений находится в [миграциях](prisma/migrations/). Успешный Health проверяет подключение к БД и не гарантирует наличие таблиц.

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

Храните тесты в папке `tests/` соответствующего модуля. Команда `npm test` запускает модульные тесты `*.test.ts`, исключая `*.e2e.test.ts`. Последние запускаются отдельно через `npm run test:e2e`. Для полного прогона нужна локальная PostgreSQL с применёнными миграциями. Тесты авторизации создают записи в базе.

Проверка доставки пропускается без `MAILPIT_EMAIL`. Чтобы включить её, зарегистрируйте новый тестовый адрес и убедитесь, что в Mailpit есть ровно одно письмо для него. Задайте этот адрес в переменной окружения `MAILPIT_EMAIL` процесса тестов. [Тест доставки](src/modules/auth/tests/mailpit.e2e.test.ts) читает уже полученное письмо.

В [nest-cli.json](nest-cli.json) отключено автоматическое создание шаблонов тестов рядом с исходниками. Для нового сервиса добавляйте тест сразу в `tests/`, например `src/modules/health/tests/health.service.test.ts`. Если явно указать `--spec`, CLI создаст файл с суффиксом `.test.ts` рядом с сервисом. Перенесите его в `tests/` и обновите относительные импорты, чтобы Jest нашёл тест.

Чтобы проверить только конфликты регистрации с подменой Prisma, выполните `npm run test:e2e -- --runTestsByPath src/modules/auth/tests/register-conflict.e2e.test.ts`.

Для форматирования используйте `npm run format`. Jest использует флаг Node.js `--experimental-vm-modules` для загрузки Prisma и может выводить предупреждение.

Команда `start:prod` запускает собранный JavaScript. Для производственного режима задайте `NODE_ENV=production` в окружении процесса до запуска.

## Pre-commit

Один раз для каждого клона выполните из корня бэкенда `git config --local core.hooksPath .githooks`. Git будет запускать `npm run check` перед коммитом и остановит коммит при первой ошибке. Проверки читают текущее рабочее дерево. Команда `git hook run pre-commit` запускает тот же хук вручную.

Перед коммитом подготовьте локальный `.env` по инструкции выше и запустите PostgreSQL через `npm run db:up` и примените ожидающие миграции через `npm run db:deploy`.

При добавлении файла хука в Git задайте ему исполняемый режим командой `git add --chmod=+x -- .githooks/pre-commit`. Режим сохранится в коммите и будет доступен в новых клонах.
