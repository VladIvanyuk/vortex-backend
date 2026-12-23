import { Test } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { HealthService } from '../health.service';

describe('Проверка состояния сервера', () => {
  const query = jest.fn();
  let health: HealthService;
  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        HealthService,
        { provide: PrismaService, useValue: { $queryRaw: query } },
      ],
    }).compile();
    health = module.get(HealthService);
  });
  it('Сообщает об успешном подключении к базе', async () => {
    query.mockResolvedValueOnce([{}]);
    await expect(health.check()).resolves.toEqual({
      status: 'ok',
      database: 'up',
    });
  });
  it('Скрывает подробности ошибки подключения', async () => {
    query.mockRejectedValueOnce(new Error('данные подключения'));
    const failure: unknown = await health
      .check()
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect((failure as ServiceUnavailableException).getResponse()).toEqual({
      status: 'error',
      database: 'down',
    });
  });
});
