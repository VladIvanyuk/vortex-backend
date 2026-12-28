import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import { AppModule } from '../../../app.module';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AuthService } from '../auth.service';
import { HashService } from '../services/hash.service';
import { SessionService } from '../services/session.service';

describe('Сессии пользователей в PostgreSQL', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let sessions: SessionService;
  let auth: AuthService;
  let passwordHash: string;
  const password = 'Test-only-123!';
  const ids: number[] = [];
  const digest = (token: string) =>
    createHash('sha256').update(token).digest('hex');

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    sessions = moduleRef.get(SessionService);
    auth = moduleRef.get(AuthService);
    passwordHash = await moduleRef.get(HashService).hashPassword(password);
  });

  afterEach(async () => {
    if (ids.length) {
      await prisma.user.deleteMany({ where: { id: { in: ids.splice(0) } } });
    }
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  async function createUser() {
    const nickname = 'S' + randomBytes(7).toString('hex');
    const user = await prisma.user.create({
      data: {
        email: nickname + '@example.invalid',
        nickname,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
      select: { id: true, email: true },
    });
    ids.push(user.id);
    return user;
  }

  function stored(userId: number) {
    return prisma.$queryRaw<{ tokenHash: string; expiresAt: Date }[]>`
      SELECT "tokenHash", "expiresAt" FROM "Session" WHERE "userId" = ${userId}
    `;
  }

  async function checkIssuedAt(userId: number, start: number, end: number) {
    const { createdAt } = await prisma.session.findUniqueOrThrow({
      where: { userId },
      select: { createdAt: true },
    });
    expect(createdAt.getTime()).toBeGreaterThanOrEqual(start);
    expect(createdAt.getTime()).toBeLessThanOrEqual(end);
  }

  it('При входе сохраняет хеш токена и настроенный срок сессии', async () => {
    const user = await createUser();
    const ttl = moduleRef.get(ConfigService).getOrThrow<number>('SESSION.ttl');
    const start = Date.now();
    const issued = await sessions.issue(user.id);
    const end = Date.now();
    await checkIssuedAt(user.id, start, end);
    const { token, expiresAt } = issued;
    expect(issued).toStrictEqual({ token, expiresAt });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url').toString('base64url')).toBe(token);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(start + ttl);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(end + ttl);
    await expect(stored(user.id)).resolves.toStrictEqual([
      { tokenHash: digest(token), expiresAt },
    ]);
    const rows = await prisma.$queryRaw<{ record: string }[]>`
      SELECT to_jsonb(s)::text AS record FROM "Session" s WHERE "userId" = ${user.id}
    `;
    expect(rows.some(({ record }) => record.includes(token))).toBe(false);
  });

  it('Повторный выпуск сессии заменяет токен только у владельца', async () => {
    const first = await createUser();
    const other = await createUser();
    const previous = await sessions.issue(first.id);
    const independent = await sessions.issue(other.id);
    await prisma.session.update({
      where: { userId: first.id },
      data: { createdAt: new Date('2020-01-01T00:00:00Z') },
    });
    const start = Date.now();
    const next = await sessions.issue(first.id);
    await checkIssuedAt(first.id, start, Date.now());
    expect(next.token).not.toBe(previous.token);
    await expect(stored(first.id)).resolves.toEqual([
      { tokenHash: digest(next.token), expiresAt: next.expiresAt },
    ]);
    await expect(stored(other.id)).resolves.toEqual([
      {
        tokenHash: digest(independent.token),
        expiresAt: independent.expiresAt,
      },
    ]);
  });

  it('При успешном входе возвращает сохранённую сессию', async () => {
    const user = await createUser();
    const result = await auth.login(user.email, password);
    if (!result.allowed) throw new Error('Вход должен быть разрешён');
    const { token, expiresAt } = result.session;
    await expect(stored(user.id)).resolves.toStrictEqual([
      { tokenHash: digest(token), expiresAt },
    ]);
  });

  it('Сохраняет действующую сессию при неверном пароле', async () => {
    const user = await createUser();
    const current = await sessions.issue(user.id);
    await expect(auth.login(user.email, 'wrong')).resolves.toEqual({
      allowed: false,
      code: 'INVALID_CREDENTIALS',
    });
    await expect(stored(user.id)).resolves.toEqual([
      { tokenHash: digest(current.token), expiresAt: current.expiresAt },
    ]);
  });

  it('Одновременный выпуск сессии оставляет один токен', async () => {
    const { id } = await createUser();
    const results = await Promise.all([sessions.issue(id), sessions.issue(id)]);
    expect(results[0].token).not.toBe(results[1].token);
    const rows = await stored(id);
    expect(rows).toHaveLength(1);
    expect(
      results.map(({ token, expiresAt }) => ({
        tokenHash: digest(token),
        expiresAt,
      })),
    ).toContainEqual(rows[0]);
  });

  it('Выпуск сессии завершается ошибкой для удалённого аккаунта', async () => {
    const { id } = await createUser();
    await prisma.user.delete({ where: { id } });
    await expect(sessions.issue(id)).rejects.toThrow();
    await expect(stored(id)).resolves.toEqual([]);
  });

  it('Выпуск сессии и удаление аккаунта не оставляют записи', async () => {
    const { id } = await createUser();
    await sessions.issue(id);
    await prisma.user.delete({ where: { id } });
    await expect(stored(id)).resolves.toEqual([]);
  });
});
