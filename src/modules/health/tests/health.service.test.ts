import { Test } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { HealthService } from '../health.service';

describe('HealthService', () => {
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
  it('reports a successful probe', async () => {
    query.mockResolvedValueOnce([{}]);
    await expect(health.check()).resolves.toEqual({
      status: 'ok',
      database: 'up',
    });
  });
  it('hides connection errors', async () => {
    query.mockRejectedValueOnce(new Error('private connection details'));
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
