import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { SessionService } from './services/session.service';
import { SessionCookieService } from './services/session-cookie.service';
import { TokenService } from './services/token.service';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionGuard } from './guards/session.guard';
import { PasswordService } from './services/password.service';
import { VerificationEmailService } from './services/verification-email.service';
import { HashService } from './services/hash.service';

@Module({
  imports: [UsersModule, PrismaModule],
  controllers: [AuthController],
  providers: [
    { provide: APP_GUARD, useClass: SessionGuard },
    AuthService,
    SessionService,
    SessionCookieService,
    TokenService,
    PasswordService,
    VerificationEmailService,
    HashService,
  ],
})
export class AuthModule {}
