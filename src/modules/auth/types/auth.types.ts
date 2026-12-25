import { LoginAccessStatusCode } from './login-access-status-code.enum';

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
