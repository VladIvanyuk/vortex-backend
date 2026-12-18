import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MinLength } from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'Vortex' })
  @IsNotEmpty({ message: 'Введите никнейм' })
  @IsString({ message: 'Никнейм должен быть строкой' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  nickname!: string;

  @ApiProperty({ format: 'email', example: 'player@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsEmail({}, { message: 'Введите корректный адрес электронной почты' })
  email!: string;

  @ApiProperty({ format: 'password', writeOnly: true, minLength: 8 })
  @MinLength(8, { message: 'Пароль должен содержать минимум 8 символов' })
  password!: string;

  @ApiProperty({ format: 'password', writeOnly: true })
  @IsNotEmpty({ message: 'Введите пароль ещё раз' })
  @IsString({ message: 'Подтверждение пароля должно быть строкой' })
  confirmPassword!: string;
}
