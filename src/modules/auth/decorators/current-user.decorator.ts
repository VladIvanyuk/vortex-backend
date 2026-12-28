import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../dto/authenticated-user.dto';
import type { SessionRequest } from '../types/auth.types';

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthenticatedUser => {
    const { user } = context.switchToHttp().getRequest<SessionRequest>();
    if (!user) throw new UnauthorizedException();
    return user;
  },
);
