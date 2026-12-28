import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { HashService } from '../services/hash.service';
import { SessionService } from '../services/session.service';

describe('Текущий пользователь через HTTP', () => {
  const path = '/api/v1/auth/me';
  const password = 'Test-only-123!';
  const ids: number[] = [];
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let sessions: SessionService;
  let origin: string;
  let passwordHash: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
    prisma = app.get(PrismaService);
    sessions = app.get(SessionService);
    origin = app.get(ConfigService).getOrThrow<string>('FRONTEND_ORIGIN');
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
      .expect('Cache-Control', 'no-store')
      .expect('Access-Control-Allow-Credentials', 'true');
    expect(response.body).toEqual(user);
    expect(response.headers['set-cookie']).toBeUndefined();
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
    const lookup = jest.spyOn(sessions, 'findActiveUser');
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
      .spyOn(sessions, 'findActiveUser')
      .mockRejectedValueOnce(new Error('Ошибка хранилища'));
    const response = await request(server)
      .get(path)
      .set('Cookie', `vortex_session=${'a'.repeat(43)}`)
      .expect(500);
    expect(response.text).not.toContain('Ошибка хранилища');
    expect(response.headers['set-cookie']).toBeUndefined();
  });
});
