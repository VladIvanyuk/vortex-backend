import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { UsersService } from '../../users/users.service';
import { AuthService } from '../auth.service';
import { HashService } from '../services/hash.service';
import { PasswordService } from '../services/password.service';
import { SessionService } from '../services/session.service';
import { TokenService } from '../services/token.service';
import { VerificationEmailService } from '../services/verification-email.service';

describe('Запрос восстановления пароля', () => {
  const email = 'player@example.test';
  const token = 'test-only-token';
  const sendPasswordResetEmail = jest.fn<Promise<void>, [unknown]>();
  let auth: AuthService;

  beforeEach(async () => {
    sendPasswordResetEmail.mockReset().mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: {} },
        { provide: PasswordService, useValue: {} },
        { provide: HashService, useValue: {} },
        { provide: TokenService, useValue: {} },
        { provide: SessionService, useValue: {} },
        {
          provide: VerificationEmailService,
          useValue: { sendPasswordResetEmail },
        },
      ],
    }).compile();
    auth = moduleRef.get(AuthService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('передаёт токен только почтовому сервису и не ждёт SMTP', async () => {
    const issue = jest.spyOn(auth, 'issuePasswordResetToken');
    issue.mockResolvedValue(token);
    const pending = new Promise<void>(() => {
      // Имитируем SMTP-сервер, который ещё не ответил.
    });
    sendPasswordResetEmail.mockReturnValueOnce(pending);

    await expect(auth.requestPasswordReset(email)).resolves.toBeUndefined();

    expect(issue).toHaveBeenCalledWith(email);
    expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(sendPasswordResetEmail).toHaveBeenCalledWith({ email, token });
  });

  it('без выданного токена не отправляет письмо', async () => {
    jest.spyOn(auth, 'issuePasswordResetToken').mockResolvedValue(null);

    await expect(auth.requestPasswordReset(email)).resolves.toBeUndefined();
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('при ошибке записи токена не отправляет письмо', async () => {
    const error = new Error('Ошибка базы данных');
    jest.spyOn(auth, 'issuePasswordResetToken').mockRejectedValue(error);

    await expect(auth.requestPasswordReset(email)).rejects.toBe(error);
    expect(sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('при сбое SMTP пишет в журнал только общее сообщение', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    jest.spyOn(auth, 'issuePasswordResetToken').mockResolvedValue(token);
    sendPasswordResetEmail.mockRejectedValue(new Error(email + token));

    await expect(auth.requestPasswordReset(email)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      'Не удалось отправить письмо восстановления пароля',
    );
  });
});
