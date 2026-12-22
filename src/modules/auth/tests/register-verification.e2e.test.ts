import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { EmailVerificationTokenService } from '../services/email-verification-token.service';
import { VerificationEmailService } from '../services/verification-email.service';

describe('POST /api/v1/auth/register (email verification)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tokens: EmailVerificationTokenService;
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
    tokens = app.get(EmailVerificationTokenService);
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

  it('stores the digest and expiry without exposing them', async () => {
    const input = account();
    const { email, nickname } = input;
    const { token, tokenHash, expiresAt } = tokens.issue();
    const issue = jest.spyOn(tokens, 'issue').mockReturnValueOnce({
      token,
      tokenHash,
      expiresAt,
    });

    const response = await register(input).expect(201);
    const saved = await findAccount(email);

    expect(issue).toHaveBeenCalledTimes(1);
    expect(saved).toMatchObject({
      emailVerifiedAt: null,
      emailVerificationToken: { tokenHash, expiresAt },
    });
    expect(response.body).toEqual({ id: saved?.id, email, nickname });
  });

  it('sends the issued token once after the account is committed', async () => {
    const input = account();
    const issued = tokens.issue();
    jest.spyOn(tokens, 'issue').mockReturnValueOnce(issued);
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

  it('keeps the account and public response on SMTP failure', async () => {
    const input = account();
    const issued = tokens.issue();
    jest.spyOn(tokens, 'issue').mockReturnValueOnce(issued);
    sendVerificationEmail.mockRejectedValueOnce(new Error('SMTP offline'));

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

  it('rolls back the new account on a digest collision', async () => {
    const owner = account();
    const other = account();
    const issued = tokens.issue();
    jest.spyOn(tokens, 'issue').mockReturnValue(issued);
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

  it('preserves the original token on duplicate registration', async () => {
    const input = account();
    await register(input).expect(201);
    const original = await findAccount(input.email);
    expect(original?.emailVerificationToken).toBeTruthy();
    sendVerificationEmail.mockClear();

    await register(input).expect(409);

    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(await findAccount(input.email)).toEqual(original);
  });

  it('rejects mismatched passwords before issuing a token', async () => {
    const input = account();
    const issue = jest.spyOn(tokens, 'issue');

    await register({ ...input, confirmPassword: 'Different-123' }).expect(400);

    expect(issue).not.toHaveBeenCalled();
    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(await findAccount(input.email)).toBeNull();
  });
});
