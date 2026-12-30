import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AuthService } from '../auth.service';
import { TokenService } from '../services/token.service';

describe('Подтверждение почты по одноразовой ссылке', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: TokenService;
  const ids: number[] = [];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);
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

  async function fixture(expiresAt?: Date, emailVerifiedAt?: Date) {
    const nickname = 'V' + randomBytes(7).toString('hex');
    const issued = tokens.issueToken(new Date(Date.now() + 86_400_000));
    const { id } = await prisma.user.create({
      data: {
        nickname,
        email: nickname + '@example.invalid',
        passwordHash: 'test-only',
        emailVerifiedAt: emailVerifiedAt ?? null,
        emailVerificationToken: {
          create: {
            tokenHash: issued.tokenHash,
            expiresAt: expiresAt ?? issued.expiresAt,
          },
        },
      },
      select: { id: true },
    });
    ids.push(id);
    return { id, ...issued };
  }

  function state(id: number) {
    return prisma.user.findUniqueOrThrow({
      where: { id },
      select: { emailVerifiedAt: true, emailVerificationToken: true },
    });
  }

  function verify(body: object) {
    return request(app.getHttpServer() as Server)
      .post('/api/v1/auth/verify-email')
      .send(body);
  }

  it('Подтверждает почту владельца и отклоняет повтор', async () => {
    const owner = await fixture();
    const other = await fixture();
    const untouched = await state(other.id);
    const start = Date.now();
    const result = await verify({ token: owner.token }).expect(204);
    expect(result.text).toBe('');
    const saved = await state(owner.id);
    expect(saved.emailVerifiedAt?.getTime()).toBeGreaterThanOrEqual(start);
    expect(saved.emailVerifiedAt?.getTime()).toBeLessThanOrEqual(Date.now());
    expect(saved.emailVerificationToken).toBeNull();
    await verify({ token: owner.token }).expect(400);
    expect(await state(owner.id)).toEqual(saved);
    expect(await state(other.id)).toEqual(untouched);
  });

  it('Одинаково отклоняет истёкший и неизвестный токены', async () => {
    const expired = await fixture(new Date(Date.now() - 1000));
    const unknown = tokens.issueToken(new Date(Date.now() + 86_400_000));
    const first = await verify({ token: expired.token }).expect(400);
    const second = await verify({ token: unknown.token }).expect(400);
    expect(first.body).toEqual({
      statusCode: 400,
      message: 'Ссылка подтверждения недействительна',
      error: 'Bad Request',
    });
    expect(first.body).toEqual(second.body);
    expect(first.text).not.toContain(expired.token);
    expect(first.text).not.toContain(expired.tokenHash);
    expect((await state(expired.id)).emailVerifiedAt).toBeNull();
  });

  it('Откатывает удаление токена, если почта уже подтверждена', async () => {
    const date = new Date('2025-01-01T00:00:00Z');
    const owner = await fixture(undefined, date);
    const before = await state(owner.id);
    expect(before.emailVerificationToken?.tokenHash).toBe(owner.tokenHash);
    await verify({ token: owner.token }).expect(400);
    expect(await state(owner.id)).toEqual(before);
  });

  it('Принимает только один из двух одновременных запросов', async () => {
    const { id, token } = await fixture();
    const results = await Promise.all([verify({ token }), verify({ token })]);
    expect(results.map((result) => result.status).sort()).toEqual([204, 400]);
    const saved = await state(id);
    expect(saved.emailVerifiedAt).toBeInstanceOf(Date);
    expect(saved.emailVerificationToken).toBeNull();
  });

  it('Отклоняет запрос с userId и сохраняет токен', async () => {
    const { id, token } = await fixture();
    const before = await state(id);
    await verify({ token, userId: id }).expect(400);
    expect(await state(id)).toEqual(before);
  });

  it.each([
    { reason: 'поле отсутствует', body: {} },
    { reason: 'передан null', body: { token: null } },
    { reason: 'передано число', body: { token: 123 } },
    { reason: 'строка пуста', body: { token: '' } },
    { reason: 'токен слишком короткий', body: { token: 'A'.repeat(42) } },
    { reason: 'токен слишком длинный', body: { token: 'A'.repeat(44) } },
    { reason: 'есть знак равенства', body: { token: 'A'.repeat(42) + '=' } },
  ])('Отклоняет запрос, если $reason', async ({ body }) => {
    const handler = jest.spyOn(app.get(AuthService), 'verifyEmail');
    await verify(body).expect(400);
    expect(handler).not.toHaveBeenCalled();
  });
});
