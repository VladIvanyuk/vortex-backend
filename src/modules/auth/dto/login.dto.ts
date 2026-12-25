import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class LoginDto {
  @ApiProperty({ format: 'email', example: 'player@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsEmail({}, { message: 'Введите корректный адрес электронной почты' })
  email!: string;

  @ApiProperty({ format: 'password', writeOnly: true, minLength: 1 })
  @IsNotEmpty({ message: 'Введите пароль' })
  @IsString({ message: 'Пароль должен быть строкой' })
  password!: string;
}
