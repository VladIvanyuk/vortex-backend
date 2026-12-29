import { Controller, Get, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import type { Environment } from '../../../config/env.validation';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { HashService } from '../services/hash.service';
import { SessionService } from '../services/session.service';

@Controller('test-activity')
class ActivityController {
  @Get()
  activity() {
    return { ok: true };
  }
}

describe('Текущий пользователь через HTTP', () => {
  const path = '/api/v1/auth/me';
  const activity = '/api/v1/test-activity';
  const password = 'Test-only-123!';
  const ids: number[] = [];
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let sessions: SessionService;
  let origin: string;
  let passwordHash: string;
  let policy: Environment['SESSION'];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ActivityController],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
    prisma = app.get(PrismaService);
    sessions = app.get(SessionService);
    const config = app.get(ConfigService);
    origin = config.getOrThrow<string>('FRONTEND_ORIGIN');
    policy = config.getOrThrow<Environment['SESSION']>('SESSION');
    passwordHash = await app.get(HashService).hashPassword(password);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (ids.length) {
      await prisma.user.deleteMany({ where: { id: { in: ids.splice(0) } } });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  async function createUser() {
    const nickname = 'M' + randomBytes(7).toString('hex');
    const user = await prisma.user.create({
      data: {
        nickname,
        email: nickname.toLowerCase() + '@example.invalid',
        passwordHash,
        emailVerifiedAt: new Date(),
      },
      select: { id: true, email: true, nickname: true },
    });
    ids.push(user.id);
    return user;
  }

  function stored(userId: number) {
    return prisma.session.findUniqueOrThrow({ where: { userId } });
  }

  async function expectUnauthorized(cookie?: string) {
    const req = request(server).get(path);
    if (cookie) req.set('Cookie', cookie);
    const response = await req.expect(401);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.body).toEqual({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Необходимо войти в аккаунт',
      error: 'Unauthorized',
    });
  }

  async function nearExpiry() {
    const user = await createUser();
    const { token } = await sessions.issue(user.id);
    const before = await prisma.session.update({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() + policy.threshold / 2) },
    });
    return { user, before, cookie: `vortex_session=${token}` };
  }

  it('Чтение профиля не продлевает сессию у порога истечения', async () => {
    const { user, before, cookie } = await nearExpiry();
    const response = await request(server).get(path).set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body).toEqual(user);
    expect(response.headers['set-cookie']).toBeUndefined();
    await expect(stored(user.id)).resolves.toEqual(before);
  });

  it('Два запроса продлевают сессию один раз и сохраняют токен', async () => {
    const { user, before, cookie } = await nearExpiry();
    const visit = () =>
      request(server).get(activity).set('Cookie', cookie).expect(200);
    const start = Date.now();
    const responses = await Promise.all([visit(), visit()]);
    const end = Date.now();
    const updated = await stored(user.id);
    expect(updated.userId).toBe(before.userId);
    expect(updated.tokenHash).toBe(before.tokenHash);
    expect(updated.createdAt).toEqual(before.createdAt);
    expect(updated.expiresAt).toBeInstanceOf(Date);
    const limit = before.createdAt.getTime() + policy.maxLifetime;
    const expiry = updated.expiresAt.getTime();
    expect(expiry).toBeGreaterThanOrEqual(Math.min(start + policy.ttl, limit));
    expect(expiry).toBeLessThanOrEqual(Math.min(end + policy.ttl, limit));
    const cookies = responses.flatMap((res) => res.get('Set-Cookie') ?? []);
    expect(cookies).toHaveLength(1);
    const [pair, ...attributes] = cookies[0].split(/;\s*/);
    expect(pair).toBe(cookie);
    expect(attributes).toEqual(
      expect.arrayContaining([
        'HttpOnly',
        'Path=/',
        'SameSite=Lax',
        `Expires=${updated.expiresAt.toUTCString()}`,
      ]),
    );
    const again = await visit();
    expect(again.headers['set-cookie']).toBeUndefined();
    await expect(stored(user.id)).resolves.toEqual(updated);
  });

  it('Ограничивает продление максимальным сроком от входа', async () => {
    const { user, cookie } = await nearExpiry();
    const limit = Date.now() + Math.floor(policy.threshold * 0.75);
    await prisma.session.update({
      where: { userId: user.id },
      data: { createdAt: new Date(limit - policy.maxLifetime) },
    });
    const visit = () =>
      request(server).get(activity).set('Cookie', cookie).expect(200);
    await visit();
    expect((await stored(user.id)).expiresAt).toEqual(new Date(limit));
    const again = await visit();
    expect(again.headers['set-cookie']).toBeUndefined();
  });

  it('По достижении предела отклоняет непросроченную cookie', async () => {
    const { user, cookie } = await nearExpiry();
    await prisma.session.update({
      where: { userId: user.id },
      data: { createdAt: new Date(Date.now() - policy.maxLifetime) },
    });
    await expectUnauthorized(cookie);
    await request(server).get(activity).set('Cookie', cookie).expect(401);
  });

  it('От входа до выхода читает профиль без продления сессии', async () => {
    const user = await createUser();
    const login = await request(server)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email: user.email, password })
      .expect(204);
    const [cookie] = login.get('Set-Cookie') ?? [];
    expect(cookie).toMatch(/^vortex_session=/);
    const pair = cookie.split(';')[0];
    const before = await stored(user.id);

    const response = await request(server)
      .get(path)
      .set('Origin', origin)
      .set('Cookie', `theme=dark; ${pair}; language=ru`)
      .expect(200)
      .expect('Cache-Control', 'no-store');
    const { headers } = response;
    expect(headers['access-control-allow-origin']).toBeUndefined();
    expect(headers['access-control-allow-credentials']).toBeUndefined();
    expect(response.body).toEqual(user);
    expect(headers['set-cookie']).toBeUndefined();
    await expect(stored(user.id)).resolves.toEqual(before);

    await request(server)
      .post('/api/v1/auth/logout')
      .set('Origin', origin)
      .set('Cookie', pair)
      .expect(204);
    await expectUnauthorized(pair);
  });

  it.each([
    ['нет cookie', undefined],
    ['другое имя', `old_vortex_session=${'a'.repeat(43)}`],
    ['пустой токен', 'vortex_session='],
    ['короткий токен', 'vortex_session=abc'],
    ['недопустимый символ', `vortex_session=${'a'.repeat(42)}!`],
    ['объект вместо строки', 'vortex_session=j%3A%7B%7D'],
  ])('Отклоняет запрос без поиска сессии (%s)', async (_, cookie) => {
    const lookup = jest.spyOn(sessions, 'resolveSession');
    await expectUnauthorized(cookie);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('Отклоняет неизвестный токен корректного формата', async () => {
    const token = randomBytes(32).toString('base64url');
    await expectUnauthorized(`vortex_session=${token}`);
  });

  it('Отклоняет истёкшую сессию без изменения записи', async () => {
    const { id } = await createUser();
    const { token } = await sessions.issue(id);
    const expired = await prisma.session.update({
      where: { userId: id },
      data: { expiresAt: new Date(0) },
    });
    await expectUnauthorized(`vortex_session=${token}`);
    await expect(stored(id)).resolves.toEqual(expired);
  });

  it('После замены сессии принимает только новый токен', async () => {
    const user = await createUser();
    const first = await sessions.issue(user.id);
    const second = await sessions.issue(user.id);
    await expectUnauthorized(`vortex_session=${first.token}`);
    await request(server)
      .get(path)
      .set('Cookie', `vortex_session=${second.token}`)
      .expect(200, user);
  });

  it('При сбое хранилища возвращает 500 и скрывает детали', async () => {
    jest
      .spyOn(sessions, 'resolveSession')
      .mockRejectedValueOnce(new Error('Ошибка хранилища'));
    const response = await request(server)
      .get(path)
      .set('Cookie', `vortex_session=${'a'.repeat(43)}`)
      .expect(500);
    expect(response.text).not.toContain('Ошибка хранилища');
    expect(response.headers['set-cookie']).toBeUndefined();
  });
});
