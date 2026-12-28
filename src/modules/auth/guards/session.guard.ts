import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PUBLIC_ROUTE } from '../../../common/decorators/public.decorator';
import { AuthService } from '../auth.service';
import { readSessionToken } from '../helpers/session-cookie';
import type { SessionRequest } from '../types/auth.types';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.get<boolean>(PUBLIC_ROUTE, context.getHandler())) {
      return true;
    }

    const request = context.switchToHttp().getRequest<SessionRequest>();
    const token = readSessionToken(request);
    const user = token ? await this.auth.getCurrentUser(token) : null;

    if (!user) {
      throw new UnauthorizedException({
        statusCode: HttpStatus.UNAUTHORIZED,
        code: 'UNAUTHORIZED',
        message: 'Необходимо войти в аккаунт',
        error: 'Unauthorized',
      });
    }

    request.user = user;
    return true;
  }
}
