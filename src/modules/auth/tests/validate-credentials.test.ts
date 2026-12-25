import { Test } from '@nestjs/testing';
import { UsersService } from '../../users/users.service';
import { AuthService } from '../auth.service';
import { TokenService } from '../services/token.service';
import { HashService } from '../services/hash.service';
import { PasswordService } from '../services/password.service';
import { SessionService } from '../services/session.service';
import { VerificationEmailService } from '../services/verification-email.service';

describe('Проверка учётных данных для входа', () => {
  const email = 'Player@example.com';
  const password = ' пароль с пробелами ';
  const account = {
    id: 42,
    passwordHash: 'test-hash',
    emailVerifiedAt: new Date('2026-12-01T10:00:00Z'),
  };
  const findForLogin = jest.fn();
  const verifyPassword = jest.fn();
  const issue = jest.fn();
  let service: AuthService;

  beforeEach(async () => {
    issue.mockReset();
    findForLogin.mockReset().mockResolvedValue({ ...account });
    verifyPassword.mockReset().mockResolvedValue(true);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: SessionService, useValue: { issue } },
        { provide: UsersService, useValue: { findForLogin } },
        { provide: HashService, useValue: { verifyPassword } },
        { provide: PasswordService, useValue: {} },
        { provide: TokenService, useValue: {} },
        { provide: VerificationEmailService, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  const validate = () => service.validateCredentials(email, password);

  it('Сохраняет регистр почты и пробелы пароля, не возвращает хеш', async () => {
    await expect(validate()).resolves.toStrictEqual({
      id: account.id,
      emailVerifiedAt: account.emailVerifiedAt,
    });
    expect(findForLogin).toHaveBeenCalledWith(email);
    expect(verifyPassword).toHaveBeenCalledWith(account.passwordHash, password);
  });

  it('Сохраняет признак неподтверждённой почты при верном пароле', async () => {
    findForLogin.mockResolvedValue({
      id: 7,
      passwordHash: 'other-hash',
      emailVerifiedAt: null,
    });

    await expect(validate()).resolves.toStrictEqual({
      id: 7,
      emailVerifiedAt: null,
    });
    expect(verifyPassword).toHaveBeenCalledWith('other-hash', password);
  });

  it('Возвращает null для неизвестного адреса', async () => {
    findForLogin.mockResolvedValue(null);
    await expect(validate()).resolves.toBeNull();
  });

  it('Возвращает null при неверном пароле', async () => {
    verifyPassword.mockResolvedValue(false);
    await expect(validate()).resolves.toBeNull();
  });

  it('Передаёт ошибку поиска вызывающему коду', async () => {
    const error = new Error('Ошибка поиска');
    findForLogin.mockRejectedValue(error);
    await expect(validate()).rejects.toBe(error);
  });

  it('Передаёт ошибку проверки хеша вызывающему коду', async () => {
    const error = new Error('Ошибка проверки хеша');
    verifyPassword.mockRejectedValue(error);
    await expect(validate()).rejects.toBe(error);
  });

  describe('Допуск к входу', () => {
    const check = () => service.checkLoginAccess(email, password);
    const invalid = { allowed: false, code: 'INVALID_CREDENTIALS' };

    it('Разрешает вход с подтверждённой почтой и возвращает только идентификатор', async () => {
      await expect(check()).resolves.toStrictEqual({
        allowed: true,
        userId: account.id,
      });
      expect(findForLogin).toHaveBeenCalledWith(email);
      expect(verifyPassword).toHaveBeenCalledWith(
        account.passwordHash,
        password,
      );
    });

    it('Отказывает при неизвестной почте', async () => {
      findForLogin.mockResolvedValue(null);
      await expect(check()).resolves.toStrictEqual(invalid);
    });

    it('Отказывает при неверном пароле', async () => {
      verifyPassword.mockResolvedValue(false);
      await expect(check()).resolves.toStrictEqual(invalid);
    });

    it('Скрывает статус неподтверждённой почты при неверном пароле', async () => {
      findForLogin.mockResolvedValue({ ...account, emailVerifiedAt: null });
      verifyPassword.mockResolvedValue(false);
      await expect(check()).resolves.toStrictEqual(invalid);
    });

    it('Просит подтвердить почту при верном пароле', async () => {
      findForLogin.mockResolvedValue({ ...account, emailVerifiedAt: null });
      await expect(check()).resolves.toStrictEqual({
        allowed: false,
        code: 'EMAIL_NOT_VERIFIED',
      });
    });

    it('Сохраняет ошибку поиска пользователя', async () => {
      const error = new Error('Ошибка поиска');
      findForLogin.mockRejectedValue(error);
      await expect(check()).rejects.toBe(error);
    });

    it('Сохраняет ошибку проверки пароля', async () => {
      const error = new Error('Ошибка проверки хеша');
      verifyPassword.mockRejectedValue(error);
      await expect(check()).rejects.toBe(error);
    });
  });

  describe('Вход с выпуском сессии', () => {
    const login = () => service.login(email, password);

    it('Выдаёт одну сессию владельцу проверенных данных', async () => {
      const session = { token: 'test-token', expiresAt: new Date(123456789) };
      issue.mockResolvedValue(session);
      await expect(login()).resolves.toStrictEqual({ allowed: true, session });
      expect(issue).toHaveBeenCalledTimes(1);
      expect(issue).toHaveBeenCalledWith(account.id);
      expect(findForLogin).toHaveBeenCalledWith(email);
      expect(verifyPassword).toHaveBeenCalledWith(
        account.passwordHash,
        password,
      );
    });

    it('Не создаёт сессию при неверном пароле', async () => {
      verifyPassword.mockResolvedValue(false);
      await expect(login()).resolves.toStrictEqual({
        allowed: false,
        code: 'INVALID_CREDENTIALS',
      });
      expect(issue).not.toHaveBeenCalled();
    });

    it('Не создаёт сессию до подтверждения почты', async () => {
      findForLogin.mockResolvedValue({ ...account, emailVerifiedAt: null });
      await expect(login()).resolves.toStrictEqual({
        allowed: false,
        code: 'EMAIL_NOT_VERIFIED',
      });
      expect(issue).not.toHaveBeenCalled();
    });

    it('Сохраняет ошибку проверки и не выпускает сессию', async () => {
      const error = new Error('Ошибка поиска');
      findForLogin.mockRejectedValue(error);
      await expect(login()).rejects.toBe(error);
      expect(issue).not.toHaveBeenCalled();
    });

    it('Передаёт ошибку записи сессии вызывающему коду', async () => {
      const error = new Error('Ошибка записи');
      issue.mockRejectedValue(error);
      await expect(login()).rejects.toBe(error);
    });
  });
});
