import { Injectable } from '@nestjs/common';
import { PasswordMismatchError } from '../errors/auth.errors';

@Injectable()
export class PasswordService {
  assertPasswordsMatch(pass: string, confirm: string) {
    if (pass !== confirm) {
      throw new PasswordMismatchError();
    }
  }
}
