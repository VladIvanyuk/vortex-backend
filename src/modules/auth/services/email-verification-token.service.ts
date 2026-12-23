import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { HashService } from './hash.service';

type EmailVerificationToken = {
  token: string;
  tokenHash: string;
  expiresAt: Date;
};

@Injectable()
export class EmailVerificationTokenService {
  constructor(private readonly hashService: HashService) {}

  issue(): EmailVerificationToken {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = this.hashService.hashEmailToken(token);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    return {
      token,
      tokenHash,
      expiresAt,
    };
  }
}
