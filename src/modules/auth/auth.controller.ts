import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { SkipSessionRefresh } from '../../common/decorators/skip-session-refresh.decorator';
import { RegistrationErrorCode } from '../users/types/registration-error-code.enum';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { AuthenticatedUser } from './dto/authenticated-user.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import {
  EmailNotVerifiedError,
  InvalidCredentialsError,
} from './errors/auth.errors';
import { OriginGuard } from './guards/origin.guard';
import { readSessionToken } from './helpers/session-cookie';
import { SessionCookieService } from './services/session-cookie.service';
import { LoginAccessStatusCode } from './types/login-access-status-code.enum';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly cookies: SessionCookieService,
  ) {}

  @Post('login')
  @Public()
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
        throw new InvalidCredentialsError();
      }
      throw new EmailNotVerifiedError();
    }

    this.cookies.set(response, result.session);
  }

  @Get('me')
  @SkipSessionRefresh()
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Текущий пользователь без продления сессии' })
  @ApiOkResponse({ type: AuthenticatedUser })
  @ApiUnauthorizedResponse({
    description: 'Нет действующей сессии',
    schema: {
      type: 'object',
      required: ['statusCode', 'code', 'message', 'error'],
      properties: {
        statusCode: { type: 'integer', example: 401 },
        code: { type: 'string', enum: ['UNAUTHORIZED'] },
        message: { type: 'string', example: 'Необходимо войти в аккаунт' },
        error: { type: 'string', example: 'Unauthorized' },
      },
    },
  })
  @ApiInternalServerErrorResponse({ description: 'Сбой проверки сессии' })
  me(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }

  @Post('logout')
  @Public()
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
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(readSessionToken(request));
    this.cookies.clear(response);
  }

  @Post('forgot-password')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Запрос письма для восстановления пароля',
    description:
      'Сессия не требуется. Одноразовая ссылка действует 30 минут и отправляется только на подтверждённую почту.',
  })
  @ApiAcceptedResponse({
    description:
      'Запрос принят. Ответ пустой для любого корректного адреса и не подтверждает доставку письма.',
  })
  @ApiBadRequestResponse({ description: 'Некорректный адрес или тело запроса' })
  forgotPassword(@Body() dto: ForgotPasswordDto): void {
    // Не привязываем время ответа к наличию аккаунта и записи токена.
    void this.auth.requestPasswordReset(dto.email).catch(() => {
      this.logger.error('Не удалось обработать запрос восстановления пароля');
    });
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Установка нового пароля по одноразовой ссылке',
    description: 'Сессия не требуется. После сброса нужно войти заново.',
  })
  @ApiNoContentResponse({ description: 'Пароль изменён, сессия отозвана' })
  @ApiBadRequestResponse({
    description:
      'Ошибка валидации, несовпадение паролей или недействительная ссылка (INVALID_PASSWORD_RESET_TOKEN)',
  })
  @ApiInternalServerErrorResponse({ description: 'Сбой установки пароля' })
  resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.auth.resetPassword(dto);
  }

  @Post('register')
  @Public()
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
  @Public()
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
