import { BusinessError } from '../../../common/errors/business.error';
import { LoginAccessStatusCode } from '../types/login-access-status-code.enum';

export class InvalidPasswordResetTokenError extends BusinessError {
  constructor() {
    super(
      'invalidInput',
      'Ссылка восстановления пароля недействительна',
      'INVALID_PASSWORD_RESET_TOKEN',
    );
  }
}

export class PasswordMismatchError extends BusinessError {
  constructor() {
    super('invalidInput', 'Пароли не совпадают');
  }
}

export class InvalidCredentialsError extends BusinessError {
  constructor() {
    super(
      'unauthenticated',
      'Неверная почта или пароль',
      LoginAccessStatusCode.InvalidCredentials,
    );
  }
}

export class EmailNotVerifiedError extends BusinessError {
  constructor() {
    super(
      'forbidden',
      'Подтвердите электронную почту для входа',
      LoginAccessStatusCode.EmailNotVerified,
    );
  }
}
