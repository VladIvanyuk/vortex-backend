import type { Request } from 'express';
import type { AuthenticatedUser } from '../dto/authenticated-user.dto';
import { LoginAccessStatusCode } from './login-access-status-code.enum';

export type SessionRequest = Request & { user?: AuthenticatedUser };

export type ActiveSession = {
  user: AuthenticatedUser;
  refreshedUntil?: Date;
};

export type IssuedSession = {
  token: string;
  expiresAt: Date;
};

export type LoginDecision =
  | { allowed: true; userId: number }
  | {
      allowed: false;
      code:
        | LoginAccessStatusCode.InvalidCredentials
        | LoginAccessStatusCode.EmailNotVerified;
    };

export type LoginResult =
  | { allowed: true; session: IssuedSession }
  | Extract<LoginDecision, { allowed: false }>;
