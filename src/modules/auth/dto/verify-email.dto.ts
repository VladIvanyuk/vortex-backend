import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

export class VerifyEmailDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/, {
    message: 'Некорректный токен подтверждения',
  })
  @ApiProperty({
    description: 'Одноразовый токен из ссылки подтверждения',
    writeOnly: true,
    pattern: '^[A-Za-z0-9_-]{43}$',
  })
  token!: string;
}
