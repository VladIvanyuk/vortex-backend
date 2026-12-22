import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import * as argon2 from 'argon2';

@Injectable()
export class PasswordService {
  async hash(password: string) {
    try {
      return await argon2.hash(password);
    } catch {
      throw new InternalServerErrorException('Ошибка при хешировании пароля');
    }
  }

  async verify(hash: string, password: string) {
    try {
      return await argon2.verify(hash, password);
    } catch {
      throw new InternalServerErrorException('Ошибка при верификации пароля');
    }
  }

  assertPasswordsMatch(pass: string, confirm: string) {
    if (pass !== confirm) {
      throw new BadRequestException('Пароли не совпадают');
    }
  }
}
