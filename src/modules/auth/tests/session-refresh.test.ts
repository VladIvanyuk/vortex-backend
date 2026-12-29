import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { validateEnv } from '../../../config/env.validation';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { SessionService } from '../services/session.service';
import { TokenService } from '../services/token.service';

describe('Правила продления сессии', () => {
  const hour = 3_600_000;
  const now = Date.UTC(2026, 11, 28);
  const config = validateEnv({ POSTGRES_PASSWORD: 'test' });
  const user = { id: 1, nickname: 'Player', email: 'player@example.invalid' };
  const createdAt = new Date(now - 13 * hour);
  const expiresAt = new Date(now + 11 * hour);
  const row = { user, createdAt, expiresAt };
  const findUnique = jest.fn();
  const updateMany = jest.fn();
  let sessions: SessionService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        SessionService,
        { provide: TokenService, useValue: {} },
        { provide: ConfigService, useValue: new ConfigService(config) },
        {
          provide: PrismaService,
          useValue: { session: { findUnique, updateMany } },
        },
      ],
    }).compile();
    sessions = moduleRef.get(SessionService);
  });

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    findUnique.mockReset().mockResolvedValue(row);
    updateMany.mockReset().mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('По умолчанию задаёт сутки, порог 12 часов и предел 7 суток', () => {
    expect(config.SESSION).toEqual({
      ttl: 24 * hour,
      threshold: 12 * hour,
      maxLifetime: 168 * hour,
    });
  });

  it.each([
    ['нулевой срок', { SESSION_TTL_HOURS: '0' }],
    ['порог равен сроку', { SESSION_REFRESH_THRESHOLD_HOURS: '24' }],
    ['предел меньше срока', { SESSION_MAX_LIFETIME_HOURS: '23' }],
  ] as const)('Отклоняет неверную настройку (%s)', (_, env) => {
    expect(() => validateEnv({ POSTGRES_PASSWORD: 'test', ...env })).toThrow();
  });

  it.each([12, 13])('Не пишет в БД при остатке %i часов', async (hours) => {
    findUnique.mockResolvedValueOnce({
      ...row,
      expiresAt: new Date(now + hours * hour),
    });
    await expect(sessions.resolveSession('hash', true)).resolves.toEqual({
      user,
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('Через 1 мс после порога продлевает на сутки от запроса', async () => {
    const previous = new Date(now + 12 * hour - 1);
    findUnique.mockResolvedValueOnce({ ...row, expiresAt: previous });
    const refreshedUntil = new Date(now + 24 * hour);
    const result = await sessions.resolveSession('hash', true);
    expect(result).toEqual({ user, refreshedUntil });
    expect(updateMany).toHaveBeenCalledWith({
      where: { tokenHash: 'hash', createdAt, expiresAt: previous },
      data: { expiresAt: refreshedUntil },
    });
  });

  it('Не продлевает сессию, истёкшую во время чтения', async () => {
    findUnique.mockResolvedValueOnce({ ...row, expiresAt: new Date(now) });
    await expect(sessions.resolveSession('hash', true)).resolves.toBeNull();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('Передаёт ошибку записи без выдачи нового срока', async () => {
    const failure = new Error('Сбой записи');
    updateMany.mockRejectedValueOnce(failure);
    await expect(sessions.resolveSession('hash', true)).rejects.toBe(failure);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it('После параллельного продления не выдаёт вторую cookie', async () => {
    updateMany.mockResolvedValueOnce({ count: 0 });
    findUnique.mockResolvedValueOnce(row).mockResolvedValueOnce({
      ...row,
      expiresAt: new Date(now + 24 * hour),
    });
    const result = await sessions.resolveSession('hash', true);
    expect(result).toEqual({ user });
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it('Отклоняет запрос, если при продлении токен уже отозван', async () => {
    updateMany.mockResolvedValueOnce({ count: 0 });
    findUnique.mockResolvedValueOnce(row).mockResolvedValueOnce(null);
    await expect(sessions.resolveSession('hash', true)).resolves.toBeNull();
    expect(findUnique).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});
