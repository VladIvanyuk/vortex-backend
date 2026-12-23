import { InternalServerErrorException } from '@nestjs/common';
import { HashService } from '../services/hash.service';

describe('Хеширование и проверка пароля', () => {
  const service = new HashService();

  it('Принимает исходный пароль и отклоняет изменённый', async () => {
    const password = ' Test-only-123 ';
    const hash = await service.hashPassword(password);

    expect(hash).toMatch(/^\$argon2/);
    expect(await service.verifyPassword(hash, password)).toBe(true);
    expect(await service.verifyPassword(hash, password.trim())).toBe(false);
  });

  it('Считает повреждённый хеш ошибкой сервера', async () => {
    await expect(
      service.verifyPassword('invalid-hash', 'Test-only-123'),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
