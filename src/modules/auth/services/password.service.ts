import { BadRequestException, Injectable } from '@nestjs/common';

@Injectable()
export class PasswordService {
  assertPasswordsMatch(pass: string, confirm: string) {
    if (pass !== confirm) {
      throw new BadRequestException('Пароли не совпадают');
    }
  }
}
