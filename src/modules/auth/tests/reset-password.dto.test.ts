import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ResetPasswordDto } from '../dto/reset-password.dto';

describe('Данные для установки нового пароля', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const password = ' пароль ';
  const token = 'a'.repeat(41) + '-_';
  const valid = { password, confirmPassword: password, token };

  function parse(body: unknown): Promise<unknown> {
    return pipe.transform(body, { type: 'body', metatype: ResetPasswordDto });
  }

  it('Сохраняет пробелы в пароле длиной восемь символов', async () => {
    await expect(parse(valid)).resolves.toEqual(valid);
  });

  it.each([
    ['нет токена', { token: undefined }],
    ['токен слишком короткий', { token: token.slice(1) }],
    ['лишний пробел', { token: token + ' ' }],
    ['неверный алфавит', { token: token.slice(1) + '+' }],
    ['пароль короче восьми символов', { password: '1234567' }],
    ['пароль не строка', { password: 12345678 }],
    ['нет подтверждения', { confirmPassword: null }],
    ['пустое подтверждение', { confirmPassword: '' }],
    ['лишнее поле', { userId: 1 }],
  ] as const)('Отклоняет запрос, если %s', async (_, fields) => {
    await expect(parse({ ...valid, ...fields })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
