import { Test, type TestingModule } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import { AppModule } from '../../../app.module';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AuthService } from '../auth.service';

describe('Выдача токена восстановления пароля в PostgreSQL', () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let auth: AuthService;
  const ids: number[] = [];

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    auth = moduleRef.get(AuthService);
  });

  afterEach(async () => {
    if (ids.length) {
      await prisma.user.deleteMany({ where: { id: { in: ids.splice(0) } } });
    }
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  async function createUser(verified = true) {
    const nickname = 'R' + randomBytes(7).toString('hex');
    const user = await prisma.user.create({
      data: {
        nickname,
        email: nickname + '@example.invalid',
        passwordHash: 'test-only',
        emailVerifiedAt: verified ? new Date() : null,
      },
      select: { id: true, email: true },
    });
    ids.push(user.id);
    return user;
  }

  async function issueHash(email: string) {
    const token = await auth.issuePasswordResetToken(email);
    if (!token) throw new Error('Ожидался токен восстановления пароля');
    return createHash('sha256').update(token).digest('hex');
  }

  it('сохраняет хеш токена на 30 минут для подтверждённой почты', async () => {
    const { id, email } = await createUser();
    const start = Date.now();
    const tokenHash = await issueHash(email);
    const end = Date.now();

    const row = await prisma.passwordResetToken.findUniqueOrThrow({
      where: { userId: id },
    });
    expect(row.tokenHash).toBe(tokenHash);
    expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(start);
    expect(row.createdAt.getTime()).toBeLessThanOrEqual(end);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(1_800_000);
  });

  it('не выдаёт токен для неизвестного адреса', async () => {
    const email = randomBytes(12).toString('hex') + '@example.invalid';
    await expect(auth.issuePasswordResetToken(email)).resolves.toBeNull();
  });

  it('не сохраняет токен для неподтверждённой почты', async () => {
    const { id, email } = await createUser(false);
    await expect(auth.issuePasswordResetToken(email)).resolves.toBeNull();
    const row = await prisma.passwordResetToken.findUnique({
      where: { userId: id },
    });
    expect(row).toBeNull();
  });

  it('заменяет действующий токен и обновляет обе даты', async () => {
    const { id, email } = await createUser();
    const oldHash = await issueHash(email);
    await prisma.passwordResetToken.update({
      where: { userId: id },
      data: {
        createdAt: new Date(Date.now() - 600_000),
        expiresAt: new Date(Date.now() + 1_200_000),
      },
    });

    const start = Date.now();
    const newHash = await issueHash(email);
    const row = await prisma.passwordResetToken.findUniqueOrThrow({
      where: { userId: id },
    });
    expect(newHash).not.toBe(oldHash);
    expect(row.tokenHash).toBe(newHash);
    expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(start);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(1_800_000);
  });

  it('при повторной выдаче не меняет токен другого пользователя', async () => {
    const first = await createUser();
    const second = await createUser();
    await issueHash(first.email);
    const secondHash = await issueHash(second.email);

    await issueHash(first.email);

    const row = await prisma.passwordResetToken.findUniqueOrThrow({
      where: { userId: second.id },
    });
    expect(row.tokenHash).toBe(secondHash);
  });

  it('при параллельной выдаче сохраняет один из двух хешей', async () => {
    const { id, email } = await createUser();
    const hashes = await Promise.all([issueHash(email), issueHash(email)]);

    const rows = await prisma.passwordResetToken.findMany({
      where: { userId: id },
    });
    expect(hashes[0]).not.toBe(hashes[1]);
    expect(rows).toHaveLength(1);
    expect(hashes).toContain(rows[0].tokenHash);
  });
});
