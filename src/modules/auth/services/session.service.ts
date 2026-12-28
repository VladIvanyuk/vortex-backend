import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import type { AuthenticatedUser } from '../dto/authenticated-user.dto';
import type { IssuedSession } from '../types/auth.types';
import { TokenService } from './token.service';

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenService: TokenService,
  ) {}

  async findActiveUser(tokenHash: string): Promise<AuthenticatedUser | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash, expiresAt: { gt: new Date() } },
      select: {
        user: { select: { id: true, email: true, nickname: true } },
      },
    });

    return session?.user ?? null;
  }

  async revokeByTokenHash(tokenHash: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { tokenHash } });
  }

  async issue(userId: number): Promise<IssuedSession> {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const token = this.tokenService.issueToken(expiresAt);

    await this.prisma.session.upsert({
      where: {
        userId,
      },
      create: {
        userId,
        tokenHash: token.tokenHash,
        expiresAt: token.expiresAt,
      },
      update: {
        tokenHash: token.tokenHash,
        expiresAt: token.expiresAt,
        createdAt: new Date(Date.now()),
      },
    });

    return {
      token: token.token,
      expiresAt: token.expiresAt,
    };
  }
}
