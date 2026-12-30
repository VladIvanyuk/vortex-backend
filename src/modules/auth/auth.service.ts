import { Injectable, Logger } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import type { RegisterDto } from './dto/register.dto';
import type { ResetPasswordDto } from './dto/reset-password.dto';
import { InvalidPasswordResetTokenError } from './errors/auth.errors';
import { PasswordService } from './services/password.service';
import { VerificationEmailService } from './services/verification-email.service';
import { HashService } from './services/hash.service';
import { LoginAccessStatusCode } from './types/login-access-status-code.enum';
import type {
  ActiveSession,
  LoginDecision,
  LoginResult,
} from './types/auth.types';
import { SessionService } from './services/session.service';
import { TokenService } from './services/token.service';

const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly passwordService: PasswordService,
    private readonly hashService: HashService,
    private readonly tokenService: TokenService,
    private readonly verificationEmail: VerificationEmailService,
    private readonly sessionsService: SessionService,
  ) {}

  async register(dto: RegisterDto) {
    this.passwordService.assertPasswordsMatch(
      dto.password,
      dto.confirmPassword,
    );

    const hashedPassword = await this.hashService.hashPassword(dto.password);

    const emailVerificationToken = this.tokenService.issueToken(
      new Date(Date.now() + 24 * 60 * 60 * 1000),
    );

    const createdUser = await this.usersService.create({
      email: dto.email,
      nickname: dto.nickname,
      passwordHash: hashedPassword,
      emailVerificationToken: {
        tokenHash: emailVerificationToken.tokenHash,
        expiresAt: emailVerificationToken.expiresAt,
      },
    });

    try {
      await this.verificationEmail.sendVerificationEmail({
        email: createdUser.email,
        token: emailVerificationToken.token,
      });
    } catch {
      this.logger.error('Не удалось отправить письмо подтверждения');
    }

    return createdUser;
  }

  async validateCredentials(
    email: string,
    password: string,
  ): Promise<{ id: number; emailVerifiedAt: Date | null } | null> {
    const user = await this.usersService.findForLogin(email);

    if (!user) {
      return null;
    }

    if (!user?.passwordHash) return null;

    const isPassVerified = await this.hashService.verifyPassword(
      user.passwordHash,
      password,
    );

    if (!isPassVerified) return null;

    return {
      id: user.id,
      emailVerifiedAt: user.emailVerifiedAt,
    };
  }

  async checkLoginAccess(
    email: string,
    password: string,
  ): Promise<LoginDecision> {
    const credentialsStatus = await this.validateCredentials(email, password);

    if (!credentialsStatus) {
      return {
        allowed: false,
        code: LoginAccessStatusCode.InvalidCredentials,
      };
    }

    if (!credentialsStatus.emailVerifiedAt) {
      return {
        allowed: false,
        code: LoginAccessStatusCode.EmailNotVerified,
      };
    }

    return {
      allowed: true,
      userId: credentialsStatus.id,
    };
  }

  async login(email: string, password: string): Promise<LoginResult> {
    const loginAccess = await this.checkLoginAccess(email, password);

    if (!loginAccess.allowed) {
      return {
        allowed: false,
        code: loginAccess.code,
      };
    }

    const session = await this.sessionsService.issue(loginAccess.userId);

    return {
      allowed: true,
      session: {
        token: session.token,
        expiresAt: session.expiresAt,
      },
    };
  }

  async resolveSession(
    token: string,
    allowRefresh: boolean,
  ): Promise<ActiveSession | null> {
    const tokenHash = this.hashService.hashToken(token);
    return this.sessionsService.resolveSession(tokenHash, allowRefresh);
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;

    const tokenHash = this.hashService.hashToken(token);
    await this.sessionsService.revokeByTokenHash(tokenHash);
  }

  async requestPasswordReset(email: string): Promise<void> {
    const token = await this.issuePasswordResetToken(email);
    if (!token) return;

    // Время ответа на запрос не должно зависеть от скорости SMTP.
    void this.verificationEmail
      .sendPasswordResetEmail({ email, token })
      .catch(() => {
        this.logger.error('Не удалось отправить письмо восстановления пароля');
      });
  }

  async issuePasswordResetToken(email: string): Promise<string | null> {
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + PASSWORD_RESET_TTL_MS);
    const { token, tokenHash } = this.tokenService.issueToken(expiresAt);

    const saved = await this.usersService.savePasswordResetToken(email, {
      tokenHash,
      createdAt,
      expiresAt,
    });

    return saved ? token : null;
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    this.passwordService.assertPasswordsMatch(
      dto.password,
      dto.confirmPassword,
    );
    const tokenHash = this.hashService.hashToken(dto.token);
    const target = await this.usersService.findResetTarget(tokenHash);
    if (!target) throw new InvalidPasswordResetTokenError();

    const passwordHash = await this.hashService.hashPassword(dto.password);
    const user = await this.usersService.resetPassword(
      target.userId,
      tokenHash,
      passwordHash,
    );
    if (!user) throw new InvalidPasswordResetTokenError();

    try {
      await this.verificationEmail.sendPasswordChangedEmail(user.email);
    } catch {
      this.logger.error('Не удалось отправить уведомление о смене пароля');
    }
  }

  async verifyEmail(token: string): Promise<void> {
    const tokenHash = this.hashService.hashToken(token);
    await this.usersService.verifyUserEmail(tokenHash);
  }
}
