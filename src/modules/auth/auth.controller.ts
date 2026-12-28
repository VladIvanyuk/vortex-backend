import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { CookieOptions, Response } from 'express';
import type { Environment } from '../../config/env.validation';
import { RegistrationErrorCode } from '../users/types/registration-error-code.enum';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { OriginGuard } from './guards/origin.guard';
import { LoginAccessStatusCode } from './types/login-access-status-code.enum';

const sessionCookie = 'vortex_session';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  private sessionCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      sameSite: 'lax',
      path: '/',
    };
  }

  @Post('login')
  @UseGuards(OriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Вход по почте и паролю',
    description: 'Публичный маршрут. Требуется Origin фронтенда.',
  })
  @ApiNoContentResponse({
    description: 'Сессия создана',
    headers: {
      'Set-Cookie': {
        description: 'HttpOnly cookie vortex_session до окончания сессии',
        schema: { type: 'string' },
      },
    },
  })
  @ApiBadRequestResponse({ description: 'Некорректные данные входа' })
  @ApiUnauthorizedResponse({
    description: 'Неверная почта или пароль (INVALID_CREDENTIALS)',
  })
  @ApiForbiddenResponse({
    description: 'Недопустимый Origin или EMAIL_NOT_VERIFIED',
  })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const result = await this.auth.login(dto.email, dto.password);
    if (!result.allowed) {
      if (result.code === LoginAccessStatusCode.InvalidCredentials) {
        throw new UnauthorizedException({
          statusCode: HttpStatus.UNAUTHORIZED,
          code: result.code,
          message: 'Неверная почта или пароль',
          error: 'Unauthorized',
        });
      }

      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        code: result.code,
        message: 'Подтвердите электронную почту для входа',
        error: 'Forbidden',
      });
    }

    response.cookie(sessionCookie, result.session.token, {
      ...this.sessionCookieOptions(),
      expires: result.session.expiresAt,
    });
  }

  @Post('logout')
  @UseGuards(OriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Выход из аккаунта',
    description:
      'Требуется Origin фронтенда. Токен берётся из cookie vortex_session. Тело запроса не требуется.',
  })
  @ApiNoContentResponse({
    description: 'Сессия завершена или уже отсутствует',
    headers: {
      'Set-Cookie': {
        description: 'Очистка cookie vortex_session',
        schema: { type: 'string' },
      },
    },
  })
  @ApiForbiddenResponse({ description: 'Недопустимый Origin' })
  @ApiInternalServerErrorResponse({ description: 'Сбой завершения сессии' })
  async logout(
    @Headers('cookie') cookie: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const prefix = `${sessionCookie}=`;
    const token = cookie
      ?.split(';')
      .map((pair) => pair.trim())
      .find((pair) => pair.startsWith(prefix))
      ?.slice(prefix.length);

    await this.auth.logout(token);
    response.clearCookie(sessionCookie, this.sessionCookieOptions());
  }

  @Post('register')
  @ApiOperation({ summary: 'Регистрация нового аккаунта' })
  @ApiCreatedResponse({
    description: 'Аккаунт создан',
    schema: {
      type: 'object',
      required: ['id', 'email', 'nickname'],
      properties: {
        id: { type: 'integer' },
        email: { type: 'string', format: 'email' },
        nickname: { type: 'string' },
      },
    },
  })
  @ApiBadRequestResponse({ description: 'Некорректные данные регистрации' })
  @ApiConflictResponse({
    description: 'Электронная почта или никнейм уже заняты',
    schema: {
      type: 'object',
      required: ['statusCode', 'code', 'message', 'error'],
      properties: {
        statusCode: { type: 'integer', example: 409 },
        code: {
          type: 'string',
          enum: Object.values(RegistrationErrorCode),
        },
        message: {
          type: 'string',
          example: 'Электронная почта уже используется',
        },
        error: { type: 'string', example: 'Conflict' },
      },
    },
  })
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Post('verify-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Подтверждение электронной почты' })
  @ApiNoContentResponse({ description: 'Почта подтверждена' })
  @ApiBadRequestResponse({
    description: 'Некорректный запрос или недействительная ссылка',
  })
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.auth.verifyEmail(dto.token);
  }
}
