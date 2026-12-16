import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export const healthy = { status: 'ok', database: 'up' } as const;
export const unavailable = { status: 'error', database: 'down' } as const;

@Injectable()
export class HealthService {
  constructor(private readonly prisma: PrismaService) {}
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return healthy;
    } catch {
      throw new ServiceUnavailableException(unavailable);
    }
  }
}
