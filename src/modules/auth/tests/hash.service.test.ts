import { InternalServerErrorException } from '@nestjs/common';
import { HashService } from '../services/hash.service';

describe('HashService passwords', () => {
  const service = new HashService();

  it('accepts the original password and rejects a different one', async () => {
    const password = ' Test-only-123 ';
    const hash = await service.hashPassword(password);

    expect(hash).toMatch(/^\$argon2/);
    expect(await service.verifyPassword(hash, password)).toBe(true);
    expect(await service.verifyPassword(hash, password.trim())).toBe(false);
  });

  it('handles a malformed stored hash as a server error', async () => {
    await expect(
      service.verifyPassword('invalid-hash', 'Test-only-123'),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
