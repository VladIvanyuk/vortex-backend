import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { PUBLIC_ROUTE } from '../../../common/decorators/public.decorator';
import { SKIP_SESSION_REFRESH } from '../../../common/decorators/skip-session-refresh.decorator';
import { AuthService } from '../auth.service';
import { readSessionToken } from '../helpers/session-cookie';
import { SessionCookieService } from '../services/session-cookie.service';
import type { SessionRequest } from '../types/auth.types';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: SessionCookieService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    if (this.reflector.get<boolean>(PUBLIC_ROUTE, handler)) {
      return true;
    }

    const http = context.switchToHttp();
    const request = http.getRequest<SessionRequest>();
    const token = readSessionToken(request);
    const skip = this.reflector.get<boolean>(SKIP_SESSION_REFRESH, handler);
    const session = token ? await this.auth.resolveSession(token, !skip) : null;

    if (!token || !session) {
      throw new UnauthorizedException({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        message: 'Необходимо войти в аккаунт',
        error: 'Unauthorized',
      });
    }

    if (session.refreshedUntil) {
      this.cookies.set(http.getResponse<Response>(), {
        token,
        expiresAt: session.refreshedUntil,
      });
    }

    request.user = session.user;
    return true;
  }
}
