import {
  Body,
  Controller,
  ForbiddenException,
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
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import type { Environment } from '../../config/env.validation';
import { RegistrationErrorCode } from '../users/types/registration-error-code.enum';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { LoginOriginGuard } from './guards/login-origin.guard';
import { LoginAccessStatusCode } from './types/login-access-status-code.enum';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  @Post('login')
  @UseGuards(LoginOriginGuard)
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

    response.cookie('vortex_session', result.session.token, {
      httpOnly: true,
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      sameSite: 'lax',
      path: '/',
      expires: result.session.expiresAt,
    });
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
