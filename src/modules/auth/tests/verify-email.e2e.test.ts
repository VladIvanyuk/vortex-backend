import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AuthService } from '../auth.service';
import { EmailVerificationTokenService } from '../services/email-verification-token.service';

describe('POST /api/v1/auth/verify-email', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: EmailVerificationTokenService;
  const ids: number[] = [];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(EmailVerificationTokenService);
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
    const issued = tokens.issue();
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

  it('confirms only the owner and rejects reuse', async () => {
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

  it('returns the same safe error for expired and unknown tokens', async () => {
    const expired = await fixture(new Date(Date.now() - 1000));
    const unknown = tokens.issue();
    const first = await verify({ token: expired.token }).expect(400);
    const second = await verify({ token: unknown.token }).expect(400);
    expect(first.body).toEqual(second.body);
    expect(first.text).not.toContain(expired.token);
    expect(first.text).not.toContain(expired.tokenHash);
    expect((await state(expired.id)).emailVerifiedAt).toBeNull();
  });

  it('rolls back token deletion if the owner is already verified', async () => {
    const date = new Date('2025-01-01T00:00:00Z');
    const owner = await fixture(undefined, date);
    const before = await state(owner.id);
    expect(before.emailVerificationToken?.tokenHash).toBe(owner.tokenHash);
    await verify({ token: owner.token }).expect(400);
    expect(await state(owner.id)).toEqual(before);
  });

  it('accepts only one concurrent request for the same token', async () => {
    const { id, token } = await fixture();
    const results = await Promise.all([verify({ token }), verify({ token })]);
    expect(results.map((result) => result.status).sort()).toEqual([204, 400]);
    const saved = await state(id);
    expect(saved.emailVerifiedAt).toBeInstanceOf(Date);
    expect(saved.emailVerificationToken).toBeNull();
  });

  it('rejects a supplied userId without consuming the token', async () => {
    const { id, token } = await fixture();
    const before = await state(id);
    await verify({ token, userId: id }).expect(400);
    expect(await state(id)).toEqual(before);
  });

  it.each([
    {},
    { token: null },
    { token: 123 },
    { token: '' },
    { token: 'A'.repeat(42) },
    { token: 'A'.repeat(44) },
    { token: 'A'.repeat(42) + '=' },
  ])('rejects malformed input %#', async (body) => {
    const handler = jest.spyOn(app.get(AuthService), 'verifyEmail');
    await verify(body).expect(400);
    expect(handler).not.toHaveBeenCalled();
  });
});
