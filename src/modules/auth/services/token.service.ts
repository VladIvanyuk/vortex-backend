import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { HashService } from './hash.service';

type VerificationToken = {
  token: string;
  tokenHash: string;
  expiresAt: Date;
};

@Injectable()
export class TokenService {
  constructor(private readonly hashService: HashService) {}

  issueToken(expiresAt: Date): VerificationToken {
    const token = this.createToken();
    const tokenHash = this.hashService.hashToken(token);

    return {
      token,
      tokenHash,
      expiresAt,
    };
  }

  private createToken() {
    return randomBytes(32).toString('base64url');
  }
}
