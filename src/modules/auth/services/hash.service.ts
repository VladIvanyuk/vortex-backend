import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { createHash } from 'crypto';
import * as argon2 from 'argon2';

@Injectable()
export class HashService {
  hashEmailToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  async hashPassword(password: string) {
    try {
      return await argon2.hash(password);
    } catch {
      throw new InternalServerErrorException('Ошибка при хешировании пароля');
    }
  }

  async verifyPassword(hash: string, password: string) {
    try {
      return await argon2.verify(hash, password);
    } catch {
      throw new InternalServerErrorException('Ошибка при верификации пароля');
    }
  }
}
