import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailVerificationTokenService } from './services/email-verification-token.service';
import { PasswordService } from './services/password.service';
import { VerificationEmailService } from './services/verification-email.service';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    EmailVerificationTokenService,
    VerificationEmailService,
  ],
})
export class AuthModule {}
