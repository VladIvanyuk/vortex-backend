import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../../config/env.validation';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import type { ActiveSession, IssuedSession } from '../types/auth.types';
import { TokenService } from './token.service';

@Injectable()
export class SessionService {
  private readonly policy: Environment['SESSION'];

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenService: TokenService,
    config: ConfigService<Environment, true>,
  ) {
    this.policy = config.getOrThrow('SESSION', { infer: true });
  }

  private findActive(tokenHash: string, now: number) {
    return this.prisma.session.findUnique({
      where: {
        tokenHash,
        expiresAt: { gt: new Date(now) },
        createdAt: { gt: new Date(now - this.policy.maxLifetime) },
      },
      select: {
        createdAt: true,
        expiresAt: true,
        user: { select: { id: true, email: true, nickname: true } },
      },
    });
  }

  async resolveSession(
    tokenHash: string,
    allowRefresh: boolean,
  ): Promise<ActiveSession | null> {
    const session = await this.findActive(tokenHash, Date.now());
    if (!session) return null;

    const { user, createdAt, expiresAt } = session;
    const { ttl, threshold, maxLifetime } = this.policy;
    const now = Date.now();
    const limit = createdAt.getTime() + maxLifetime;
    const remaining = expiresAt.getTime() - now;
    if (remaining <= 0 || now >= limit) return null;

    if (!allowRefresh || remaining >= threshold) return { user };

    const next = Math.min(now + ttl, limit);
    if (next <= expiresAt.getTime()) return { user };
    const refreshedUntil = new Date(next);
    const { count } = await this.prisma.session.updateMany({
      where: { tokenHash, createdAt, expiresAt },
      data: { expiresAt: refreshedUntil },
    });
    if (count === 1) return { user, refreshedUntil };

    // Другой запрос мог продлить сессию, заменить её или завершить.
    const current = await this.findActive(tokenHash, Date.now());
    return current ? { user: current.user } : null;
  }

  async revokeByTokenHash(tokenHash: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { tokenHash } });
  }

  async issue(userId: number): Promise<IssuedSession> {
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + this.policy.ttl);
    const token = this.tokenService.issueToken(expiresAt);

    await this.prisma.session.upsert({
      where: {
        userId,
      },
      create: {
        userId,
        createdAt,
        tokenHash: token.tokenHash,
        expiresAt: token.expiresAt,
      },
      update: {
        tokenHash: token.tokenHash,
        expiresAt: token.expiresAt,
        createdAt,
      },
    });

    return {
      token: token.token,
      expiresAt: token.expiresAt,
    };
  }
}
