import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';

type EmailVerificationToken = {
  token: string;
  tokenHash: string;
  expiresAt: Date;
};

@Injectable()
export class EmailVerificationTokenService {
  issue(): EmailVerificationToken {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    return {
      token,
      tokenHash,
      expiresAt,
    };
  }
}
