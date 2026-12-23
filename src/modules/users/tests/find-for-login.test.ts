import type { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { UsersService } from '../users.service';

describe('Поиск аккаунта для входа', () => {
  const email = 'Player@example.com';
  const findUnique = jest.fn();
  const service = new UsersService({
    user: { findUnique },
  } as unknown as PrismaService);

  beforeEach(() => {
    findUnique.mockReset();
  });

  it('Ищет по точному адресу и запрашивает только данные для входа', async () => {
    const account = {
      id: 42,
      passwordHash: 'test-hash',
      emailVerifiedAt: new Date('2026-12-01T10:00:00Z'),
    };
    findUnique.mockResolvedValue(account);

    await expect(service.findForLogin(email)).resolves.toStrictEqual(account);
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique).toHaveBeenCalledWith({
      where: { email },
      select: { id: true, passwordHash: true, emailVerifiedAt: true },
    });
  });

  it('Возвращает аккаунт с неподтверждённой почтой', async () => {
    const account = { id: 7, passwordHash: 'hash', emailVerifiedAt: null };
    findUnique.mockResolvedValue(account);

    await expect(service.findForLogin(email)).resolves.toStrictEqual(account);
  });

  it('Возвращает null для неизвестного адреса', async () => {
    findUnique.mockResolvedValue(null);

    await expect(service.findForLogin(email)).resolves.toBeNull();
  });

  it('Передаёт ошибку базы данных вызывающему коду', async () => {
    const error = new Error('База данных недоступна');
    findUnique.mockRejectedValue(error);

    await expect(service.findForLogin(email)).rejects.toBe(error);
  });
});
