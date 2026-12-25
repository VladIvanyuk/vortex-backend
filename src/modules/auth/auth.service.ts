import { Injectable, Logger } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import type { RegisterDto } from './dto/register.dto';
import { EmailVerificationTokenService } from './services/email-verification-token.service';
import { PasswordService } from './services/password.service';
import { VerificationEmailService } from './services/verification-email.service';
import { HashService } from './services/hash.service';
import { LoginAccessStatusCode } from './types/login-access-status-code.enum';
import { LoginDecision } from './types/auth.types';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly passwordService: PasswordService,
    private readonly hashService: HashService,
    private readonly verificationTokens: EmailVerificationTokenService,
    private readonly verificationEmail: VerificationEmailService,
  ) {}

  async register(dto: RegisterDto) {
    this.passwordService.assertPasswordsMatch(
      dto.password,
      dto.confirmPassword,
    );

    const hashedPassword = await this.hashService.hashPassword(dto.password);

    const emailVerificationToken = this.verificationTokens.issue();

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

    if (!credentialsStatus?.emailVerifiedAt) {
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

  async verifyEmail(token: string): Promise<void> {
    const tokenHash = this.hashService.hashEmailToken(token);
    await this.usersService.verifyUserEmail(tokenHash);
  }
}
