import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { UsersService } from '../../users/users.service';
import { AuthService } from '../auth.service';
import { HashService } from '../services/hash.service';
import { VerificationEmailService } from '../services/verification-email.service';

describe('Установка нового пароля по ссылке', () => {
  const notify = jest.fn<Promise<void>, [string]>();
  const oldPassword = 'Старый пароль';
  const password = ' Новый пароль ';
  let app: INestApplication;
  let server: Server;
  let auth: AuthService;
  let prisma: PrismaService;
  let passwordHash: string;
  let email: string;
  let userId: number;
  let token: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(VerificationEmailService)
      .useValue({ sendPasswordChangedEmail: notify })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
    auth = app.get(AuthService);
    prisma = app.get(PrismaService);
    passwordHash = await app.get(HashService).hashPassword(oldPassword);
  });

  beforeEach(async () => {
    notify.mockReset().mockResolvedValue(undefined);
    const nickname = 'P' + randomBytes(7).toString('hex');
    email = nickname + '@example.invalid';
    const user = await prisma.user.create({
      data: { nickname, email, passwordHash, emailVerifiedAt: new Date() },
      select: { id: true },
    });
    userId = user.id;
    const issued = await auth.issuePasswordResetToken(email);
    if (!issued) throw new Error('Не выдан токен восстановления');
    token = issued;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await prisma.user.deleteMany({ where: { id: userId, email } });
  });

  afterAll(async () => {
    await app.close();
  });

  function reset(next = password, confirmation = next) {
    return request(server)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: next, confirmPassword: confirmation });
  }

  async function expectInvalidLink() {
    const response = await reset().expect(400);
    expect(response.body).toEqual({
      statusCode: 400,
      code: 'INVALID_PASSWORD_RESET_TOKEN',
      message: 'Ссылка восстановления пароля недействительна',
      error: 'Bad Request',
    });
  }

  it('Отзывает сессию, меняет пароль и погашает ссылку один раз', async () => {
    const login = await auth.login(email, oldPassword);
    if (!login.allowed) throw new Error('Не удалось войти до сброса');
    const response = await reset().expect(204);
    expect(response.text).toBe('');
    expect(response.headers['set-cookie']).toBeUndefined();
    const active = await auth.resolveSession(login.session.token, false);
    expect(active).toBeNull();
    expect(await prisma.session.count({ where: { userId } })).toBe(0);
    await expectInvalidLink();
    await expect(auth.login(email, oldPassword)).resolves.toMatchObject({
      allowed: false,
      code: 'INVALID_CREDENTIALS',
    });
    await expect(auth.login(email, password)).resolves.toMatchObject({
      allowed: true,
    });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(email);
  });

  it('Сохраняет ссылку при несовпадении паролей', async () => {
    const response = await reset(password, oldPassword).expect(400);
    expect(response.body).toEqual({
      statusCode: 400,
      message: 'Пароли не совпадают',
      error: 'Bad Request',
    });
    expect(notify).not.toHaveBeenCalled();
    await reset().expect(204);
  });

  it('Отказывает по истёкшей и заменённой ссылкам до хеширования', async () => {
    const hash = jest.spyOn(app.get(HashService), 'hashPassword');
    await prisma.passwordResetToken.update({
      where: { userId },
      data: { expiresAt: new Date() },
    });
    await expectInvalidLink();
    await auth.issuePasswordResetToken(email);
    await expectInvalidLink();
    expect(hash).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('Повторно проверяет срок ссылки после хеширования', async () => {
    const users = app.get(UsersService);
    const save = users.resetPassword.bind(users);
    jest
      .spyOn(users, 'resetPassword')
      .mockImplementationOnce(async (...args) => {
        await prisma.passwordResetToken.update({
          where: { userId },
          data: { expiresAt: new Date(0) },
        });
        return save(...args);
      });
    await expectInvalidLink();
    expect(notify).not.toHaveBeenCalled();
  });

  it('При двух сбросах сохраняет только пароль победителя', async () => {
    const other = 'Другой пароль';
    const results = await Promise.all([reset(), reset(other)]);
    const statuses = results.map((response) => response.status);
    expect([...statuses].sort()).toEqual([204, 400]);
    expect(results[statuses.indexOf(400)].body).toMatchObject({
      code: 'INVALID_PASSWORD_RESET_TOKEN',
    });
    const winning = statuses[0] === 204 ? password : other;
    await expect(auth.login(email, winning)).resolves.toMatchObject({
      allowed: true,
    });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('При ошибке записи сохраняет ссылку и сессию', async () => {
    const login = await auth.login(email, oldPassword);
    if (!login.allowed) throw new Error('Не удалось войти до сброса');
    // PostgreSQL отклоняет нулевой байт в TEXT при UPDATE после DELETE.
    const hashing = app.get(HashService);
    jest.spyOn(hashing, 'hashPassword').mockResolvedValueOnce('\0');
    await reset().expect(500);
    expect(notify).not.toHaveBeenCalled();
    const active = await auth.resolveSession(login.session.token, false);
    expect(active?.user.id).toBe(userId);
    await reset().expect(204);
  });

  it('Сбой SMTP не отменяет завершённый сброс', async () => {
    notify.mockRejectedValueOnce(new Error('Ошибка почты'));
    await reset().expect(204);
    await expectInvalidLink();
    await expect(auth.login(email, password)).resolves.toMatchObject({
      allowed: true,
    });
    expect(notify).toHaveBeenCalledTimes(1);
  });
});
