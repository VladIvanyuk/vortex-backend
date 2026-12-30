import { ApiProperty, PickType } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { RegisterDto } from './register.dto';

export class ResetPasswordDto extends PickType(RegisterDto, [
  'password',
  'confirmPassword',
]) {
  @ApiProperty({
    description: 'Одноразовый токен из ссылки восстановления пароля',
    pattern: '^[A-Za-z0-9_-]{43}$',
    writeOnly: true,
  })
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'Неверный формат токена' })
  token!: string;
}
