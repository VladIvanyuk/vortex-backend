import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import type { Environment } from '../../../config/env.validation';
import { sessionCookie } from '../helpers/session-cookie';
import type { IssuedSession } from '../types/auth.types';

@Injectable()
export class SessionCookieService {
  private readonly options: CookieOptions;

  constructor(config: ConfigService<Environment, true>) {
    this.options = {
      httpOnly: true,
      secure: config.get('NODE_ENV', { infer: true }) === 'production',
      sameSite: 'lax',
      path: '/',
    };
  }

  set(response: Response, { token, expiresAt }: IssuedSession): void {
    response.cookie(sessionCookie, token, {
      ...this.options,
      expires: expiresAt,
    });
  }

  clear(response: Response): void {
    response.clearCookie(sessionCookie, this.options);
  }
}
