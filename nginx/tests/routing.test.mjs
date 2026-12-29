import assert from 'node:assert/strict';
import { test } from 'node:test';

const origin = 'http://localhost';

function request(path, options) {
  return fetch(origin + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
    ...options,
  });
}

test('Главную страницу отдаёт Next.js', async () => {
  const response = await request('/');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/html/);
  assert.match(await response.text(), /\/_next\//);
});

test('NestJS получает полный путь проверки готовности', async () => {
  const response = await request('/api/v1/health');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', database: 'up' });
});

test('В режиме разработки доступна схема Swagger вне префикса /api/v1', async () => {
  const response = await request('/api/docs-json');
  assert.equal(response.status, 200);
  const schema = await response.json();
  assert.ok(schema.paths['/api/v1/auth/me']?.get);
});

test('Для гостя прокси сохраняет ответ 401 от API', async () => {
  const response = await request('/api/v1/auth/me');
  assert.equal(response.status, 401);
});

test('При разрешённом Origin прокси передаёт очистку cookie гостю', async () => {
  const response = await request('/api/v1/auth/logout', {
    method: 'POST',
    headers: { Origin: origin },
  });
  assert.equal(response.status, 204);
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 1);
  assert.ok(cookies[0].startsWith('vortex_session=;'));
  assert.ok(cookies[0].includes('Expires=Thu, 01 Jan 1970 00:00:00 GMT'));
  assert.ok(cookies[0].includes('HttpOnly'));
});

test('При чужом Origin выход отклоняется без изменения cookie', async () => {
  const response = await request('/api/v1/auth/logout', {
    method: 'POST',
    headers: { Origin: 'https://other.example' },
  });
  assert.equal(response.status, 403);
  assert.equal(response.headers.has('set-cookie'), false);
  assert.equal(response.headers.has('access-control-allow-origin'), false);
  assert.equal(response.headers.has('access-control-allow-credentials'), false);
});
