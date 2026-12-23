import { Injectable, Logger } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import type { RegisterDto } from './dto/register.dto';
import { EmailVerificationTokenService } from './services/email-verification-token.service';
import { PasswordService } from './services/password.service';
import { VerificationEmailService } from './services/verification-email.service';
import { HashService } from './services/hash.service';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly users: UsersService,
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

    const createdUser = await this.users.create({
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

  async verifyEmail(token: string): Promise<void> {
    const tokenHash = this.hashService.hashEmailToken(token);
    await this.users.verifyUserEmail(tokenHash);
  }
}
