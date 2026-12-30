import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { BusinessExceptionFilter } from './common/filters/business-exception.filter';
import { validateEnv } from './config/env.validation';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      skipProcessEnv: true,
    }),
    HealthModule,
    AuthModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: BusinessExceptionFilter }],
})
export class AppModule {}
