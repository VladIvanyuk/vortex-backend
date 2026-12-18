import { Body, Controller, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotImplementedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @ApiOperation({ summary: 'Регистрация нового аккаунта' })
  @ApiBadRequestResponse({ description: 'Некорректные данные регистрации' })
  @ApiNotImplementedResponse({ description: 'Создание аккаунта не подключено' })
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }
}
