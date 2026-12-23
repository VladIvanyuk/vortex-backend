import { createHash } from 'node:crypto';
import { EmailVerificationTokenService } from '../services/email-verification-token.service';
import { HashService } from '../services/hash.service';

describe('EmailVerificationTokenService.issue', () => {
  const service = new EmailVerificationTokenService(new HashService());

  afterEach(() => {
    jest.useRealTimers();
  });

  it('encodes 32 bytes as unpadded base64url', () => {
    const { token } = service.issue();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const bytes = Buffer.from(token, 'base64url');
    expect(bytes).toHaveLength(32);
    expect(bytes.toString('base64url')).toBe(token);
  });

  it('returns the SHA-256 digest of the exact string in the link', () => {
    const { token, tokenHash } = service.issue();

    expect(tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
  });

  it('issues distinct tokens even within the same millisecond', () => {
    jest.useFakeTimers();
    const first = service.issue();
    const second = service.issue();

    expect(second.token).not.toBe(first.token);
    expect(second.tokenHash).not.toBe(first.tokenHash);
  });

  it('expires 24 hours after each issuance, including across years', () => {
    jest.useFakeTimers({ now: new Date('2026-12-31T23:59:59.999Z') });
    const first = service.issue();
    jest.advanceTimersByTime(1);
    const second = service.issue();

    expect(first.expiresAt).toEqual(new Date('2027-01-01T23:59:59.999Z'));
    expect(second.expiresAt).toEqual(new Date('2027-01-02T00:00:00.000Z'));
  });
});
