import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { SessionService } from '../services/session.service';

describe('Выход через HTTP с хранением сессии в PostgreSQL', () => {
  const path = '/api/v1/auth/logout';
  const ids: number[] = [];
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let sessions: SessionService;
  let origin: string;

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

  async function createSession() {
    const nickname = 'L' + randomBytes(7).toString('hex');
    const { id } = await prisma.user.create({
      data: {
        nickname,
        email: nickname + '@example.invalid',
        emailVerifiedAt: new Date(),
        passwordHash: 'test-only',
      },
    });
    ids.push(id);
    const { token } = await sessions.issue(id);
    return { id, token };
  }

  function stored(userId: number) {
    return prisma.session.findUnique({ where: { userId } });
  }

  async function logout(cookie?: string) {
    const req = request(server).post(path).set('Origin', origin);
    if (cookie) req.set('Cookie', cookie);
    const response = await req.expect(204);
    expect(response.text).toBe('');
    const cookies = response.get('Set-Cookie') ?? [];
    expect(cookies).toHaveLength(1);
    const [pair, ...attributes] = cookies[0].split(/;\s*/);
    expect(pair).toBe('vortex_session=');
    expect(attributes).toEqual(
      expect.arrayContaining([
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
        'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
      ]),
    );
  }

  it('Завершает только указанную сессию и допускает повторный выход', async () => {
    const current = await createSession();
    const other = await createSession();
    const cookie = `vortex_session=${current.token}`;
    await logout(`old_vortex_session=${other.token}; ${cookie}; theme=dark`);
    await expect(stored(current.id)).resolves.toBeNull();
    await logout(cookie);
    await expect(stored(other.id)).resolves.not.toBeNull();
  });

  it('Старый токен не отзывает сессию после нового входа', async () => {
    const { id, token } = await createSession();
    await sessions.issue(id);
    const current = await stored(id);
    await logout(`vortex_session=${token}`);
    await expect(stored(id)).resolves.toEqual(current);
  });

  it('Удаляет истёкшую сессию', async () => {
    const { id, token } = await createSession();
    await prisma.session.update({
      where: { userId: id },
      data: { expiresAt: new Date(0) },
    });
    await logout(`vortex_session=${token}`);
    await expect(stored(id)).resolves.toBeNull();
  });

  it('Без токена очищает cookie без обращения к хранилищу', async () => {
    const revoke = jest.spyOn(sessions, 'revokeByTokenHash');
    await logout();
    await logout('vortex_session=');
    await logout('other_vortex_session=unknown');
    await logout('vortex_session=j%3A%7B%7D');
    expect(revoke).not.toHaveBeenCalled();
  });

  it.each([undefined, 'https://other.invalid'])(
    'Отклоняет Origin %s без изменения сессии и cookie',
    async (value) => {
      const { id, token } = await createSession();
      const req = request(server).post(path);
      if (value) req.set('Origin', value);
      const response = await req
        .set('Cookie', `vortex_session=${token}`)
        .expect(403);
      expect(response.headers['set-cookie']).toBeUndefined();
      await expect(stored(id)).resolves.not.toBeNull();
    },
  );

  it('При сбое не очищает cookie и не раскрывает детали ошибки', async () => {
    const { id, token } = await createSession();
    jest
      .spyOn(sessions, 'revokeByTokenHash')
      .mockRejectedValueOnce(new Error('Ошибка хранилища'));
    const response = await request(server)
      .post(path)
      .set('Origin', origin)
      .set('Cookie', `vortex_session=${token}`)
      .expect(500);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).not.toContain('Ошибка хранилища');
    await expect(stored(id)).resolves.not.toBeNull();
  });
});
