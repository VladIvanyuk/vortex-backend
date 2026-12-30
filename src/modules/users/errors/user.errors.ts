import { BusinessError } from '../../../common/errors/business.error';
import { RegistrationErrorCode } from '../types/registration-error-code.enum';

export class EmailAlreadyExistsError extends BusinessError {
  constructor() {
    super(
      'conflict',
      'Электронная почта уже используется',
      RegistrationErrorCode.EmailAlreadyExists,
    );
  }
}

export class NicknameAlreadyExistsError extends BusinessError {
  constructor() {
    super(
      'conflict',
      'Никнейм уже занят',
      RegistrationErrorCode.NicknameAlreadyExists,
    );
  }
}

export class InvalidVerificationTokenError extends BusinessError {
  constructor() {
    super('invalidInput', 'Ссылка подтверждения недействительна');
  }
}
