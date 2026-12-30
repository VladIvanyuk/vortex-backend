import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AuthService } from '../auth.service';
import { VerificationEmailService } from '../services/verification-email.service';

describe('Запрос восстановления пароля через HTTP', () => {
  const path = '/api/v1/auth/forgot-password';
  const email = 'Player+test@example.invalid';
  const sendPasswordResetEmail = jest.fn<Promise<void>, [unknown]>();
  let app: INestApplication;
  let server: Server;
  let auth: AuthService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(VerificationEmailService)
      .useValue({ sendPasswordResetEmail })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
    auth = app.get(AuthService);
  });

  beforeEach(() => {
    sendPasswordResetEmail.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('без сессии возвращает 202 независимо от выдачи токена', async () => {
    const token = 'test-only-token';
    const issue = jest.spyOn(auth, 'issuePasswordResetToken');
    issue.mockResolvedValueOnce(token).mockResolvedValueOnce(null);

    for (let i = 0; i < 2; i++) {
      const response = await request(server)
        .post(path)
        .send({ email: `  ${email}  ` })
        .expect(202);

      expect(response.text).toBe('');
      expect(response.headers['set-cookie']).toBeUndefined();
    }

    expect(issue.mock.calls).toEqual([[email], [email]]);
    expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(sendPasswordResetEmail).toHaveBeenCalledWith({ email, token });
  });

  it('отвечает до завершения выдачи и не продлевает сессию', async () => {
    const resolveSession = jest.spyOn(auth, 'resolveSession');
    let finish!: () => void;
    const pending = new Promise<null>((resolve) => {
      finish = () => resolve(null);
    });
    const issue = jest.spyOn(auth, 'issuePasswordResetToken');
    issue.mockReturnValueOnce(pending);

    try {
      const response = await request(server)
        .post(path)
        .set('Cookie', `vortex_session=${'a'.repeat(43)}`)
        .send({ email })
        .timeout(2000)
        .expect(202);

      expect(issue).toHaveBeenCalledWith(email);
      expect(resolveSession).not.toHaveBeenCalled();
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(response.text).toBe('');
    } finally {
      finish();
    }
  });

  it.each([
    ['нет адреса', {}],
    ['некорректная почта', { email: 'player@' }],
    ['лишнее поле', { email, userId: 1 }],
  ] as const)('возвращает 400 до вызова сервиса, если %s', async (_, body) => {
    const reset = jest.spyOn(auth, 'requestPasswordReset');
    await request(server).post(path).send(body).expect(400);

    expect(reset).not.toHaveBeenCalled();
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('при сбое записи скрывает ошибку и не отправляет письмо', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const issue = jest.spyOn(auth, 'issuePasswordResetToken');
    issue.mockRejectedValueOnce(new Error('Ошибка записи для ' + email));

    const response = await request(server)
      .post(path)
      .send({ email })
      .expect(202);

    expect(response.text).toBe('');
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      'Не удалось обработать запрос восстановления пароля',
    );
  });
});
