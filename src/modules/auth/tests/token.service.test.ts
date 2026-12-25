import { createHash } from 'node:crypto';
import { TokenService } from '../services/token.service';
import { HashService } from '../services/hash.service';

describe('Выпуск случайного токена', () => {
  const service = new TokenService(new HashService());
  const expiry = new Date('2027-01-01T23:59:59.999Z');

  afterEach(() => {
    jest.useRealTimers();
  });

  it('Кодирует 32 байта в Base64URL без дополнения', () => {
    const { token } = service.issueToken(expiry);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const bytes = Buffer.from(token, 'base64url');
    expect(bytes).toHaveLength(32);
    expect(bytes.toString('base64url')).toBe(token);
  });

  it('Вычисляет SHA-256 от точной строки токена', () => {
    const { token, tokenHash } = service.issueToken(expiry);

    expect(tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
  });

  it('Выдаёт разные токены даже в одну миллисекунду', () => {
    jest.useFakeTimers();
    const first = service.issueToken(expiry);
    const second = service.issueToken(expiry);

    expect(second.token).not.toBe(first.token);
    expect(second.tokenHash).not.toBe(first.tokenHash);
  });

  it('Сохраняет переданный срок действия без округления', () => {
    expect(service.issueToken(expiry).expiresAt).toEqual(
      new Date('2027-01-01T23:59:59.999Z'),
    );
  });
});
