import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ForgotPasswordDto } from '../dto/forgot-password.dto';

describe('Запрос письма для восстановления пароля', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const email = 'Player+league@example.com';

  function parse(body: unknown): Promise<unknown> {
    return pipe.transform(body, { type: 'body', metatype: ForgotPasswordDto });
  }

  it('принимает только почту и убирает пробелы, сохраняя регистр', async () => {
    const result = await parse({ email: `  ${email}  ` });

    expect(result).toBeInstanceOf(ForgotPasswordDto);
    expect(result).toEqual({ email });
  });

  it.each([
    ['адрес отсутствует', {}],
    ['адрес пустой', { email: '' }],
    ['только пробелы', { email: '   ' }],
    ['неверный формат', { email: 'player@' }],
    ['вместо строки передан null', { email: null }],
    ['вместо строки передано число', { email: 123 }],
    ['вместо строки передан массив', { email: [email] }],
    ['передан пароль', { email, password: 'test-only' }],
    ['передан идентификатор пользователя', { email, userId: 1 }],
  ] as const)('отклоняет запрос, если %s', async (_, body) => {
    await expect(parse(body)).rejects.toBeInstanceOf(BadRequestException);
  });
});
