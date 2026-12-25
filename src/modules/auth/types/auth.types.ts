import { LoginAccessStatusCode } from './login-access-status-code.enum';

export type LoginDecision =
  | { allowed: true; userId: number }
  | {
      allowed: false;
      code:
        | LoginAccessStatusCode.InvalidCredentials
        | LoginAccessStatusCode.EmailNotVerified;
    };
