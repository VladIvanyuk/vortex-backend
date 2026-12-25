import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { TokenService } from '../services/token.service';
import { VerificationEmailService } from '../services/verification-email.service';

describe('Подтверждение почты при регистрации', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: TokenService;
  const sendVerificationEmail = jest.fn<Promise<void>, [unknown]>();
  const fixtures: { email: string; nickname: string }[] = [];

  function account() {
    const nickname = 'V' + randomBytes(7).toString('hex');
    const email = nickname.toLowerCase() + '@example.invalid';
    fixtures.push({ email, nickname });
    const password = 'Test-only-123';
    return { email, nickname, password, confirmPassword: password };
  }

  function register(input: ReturnType<typeof account>) {
    return request(app.getHttpServer() as Server)
      .post('/api/v1/auth/register')
      .send(input);
  }

  function findAccount(email: string) {
    return prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        emailVerifiedAt: true,
        emailVerificationToken: {
          select: { tokenHash: true, expiresAt: true },
        },
      },
    });
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(VerificationEmailService)
      .useValue({ sendVerificationEmail })
      .compile();
    app = module.createNestApplication();
    app.useLogger(false);
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    tokens = app.get(TokenService);
  });

  beforeEach(() => {
    sendVerificationEmail.mockReset().mockResolvedValue(undefined);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    for (const where of fixtures.splice(0)) {
      await prisma.user.deleteMany({ where });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('Сохраняет хеш и срок действия, не раскрывая их в ответе', async () => {
    const input = account();
    const { email, nickname } = input;
    const issue = jest.spyOn(tokens, 'issueToken');
    const start = Date.now();

    const response = await register(input).expect(201);
    const end = Date.now();
    const saved = await findAccount(email);

    expect(issue).toHaveBeenCalledTimes(1);
    const result = issue.mock.results[0];
    if (result.type !== 'return') throw new Error('Токен не выпущен');
    const { tokenHash, expiresAt } = result.value;
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(start + 86_400_000);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(end + 86_400_000);
    expect(saved).toMatchObject({
      emailVerifiedAt: null,
      emailVerificationToken: { tokenHash, expiresAt },
    });
    expect(response.body).toEqual({ id: saved?.id, email, nickname });
  });

  it('Отправляет токен один раз после сохранения аккаунта', async () => {
    const input = account();
    const issued = tokens.issueToken(new Date(Date.now() + 86_400_000));
    jest.spyOn(tokens, 'issueToken').mockReturnValueOnce(issued);
    let visibleHash: string | undefined;
    sendVerificationEmail.mockImplementationOnce(async () => {
      const saved = await findAccount(input.email);
      visibleHash = saved?.emailVerificationToken?.tokenHash;
    });

    await register(input).expect(201);

    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmail).toHaveBeenCalledWith({
      email: input.email,
      token: issued.token,
    });
    expect(visibleHash).toBe(issued.tokenHash);
  });

  it('Сохраняет аккаунт и ответ 201 при сбое SMTP', async () => {
    const input = account();
    const issued = tokens.issueToken(new Date(Date.now() + 86_400_000));
    jest.spyOn(tokens, 'issueToken').mockReturnValueOnce(issued);
    sendVerificationEmail.mockRejectedValueOnce(new Error('Сбой SMTP'));

    const response = await register(input).expect(201);
    const saved = await findAccount(input.email);

    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(saved).toMatchObject({
      emailVerifiedAt: null,
      emailVerificationToken: { tokenHash: issued.tokenHash },
    });
    expect(response.body).toEqual({
      id: saved?.id,
      email: input.email,
      nickname: input.nickname,
    });
  });

  it('Отменяет создание аккаунта при совпадении хешей', async () => {
    const owner = account();
    const other = account();
    const issued = tokens.issueToken(new Date(Date.now() + 86_400_000));
    jest.spyOn(tokens, 'issueToken').mockReturnValue(issued);
    await register(owner).expect(201);
    const original = await findAccount(owner.email);
    sendVerificationEmail.mockClear();

    const response = await register(other).expect(500);

    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(response.text).not.toContain(issued.token);
    expect(response.text).not.toContain(issued.tokenHash);
    expect(await findAccount(other.email)).toBeNull();
    expect(await findAccount(owner.email)).toEqual(original);
  });

  it('Сохраняет исходный токен при повторной регистрации', async () => {
    const input = account();
    await register(input).expect(201);
    const original = await findAccount(input.email);
    expect(original?.emailVerificationToken).toBeTruthy();
    sendVerificationEmail.mockClear();

    await register(input).expect(409);

    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(await findAccount(input.email)).toEqual(original);
  });

  it('Отклоняет разные пароли до выпуска токена', async () => {
    const input = account();
    const issue = jest.spyOn(tokens, 'issueToken');

    await register({ ...input, confirmPassword: 'Different-123' }).expect(400);

    expect(issue).not.toHaveBeenCalled();
    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(await findAccount(input.email)).toBeNull();
  });
});
