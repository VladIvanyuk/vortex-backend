import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  EmailVerificationToken,
  type PasswordResetToken,
  Prisma,
  type User,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { RegistrationErrorCode } from './types/registration-error-code.enum';

type CreateUserInput = Pick<User, 'nickname' | 'email' | 'passwordHash'> & {
  emailVerificationToken: Pick<
    EmailVerificationToken,
    'tokenHash' | 'expiresAt'
  >;
};
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findForLogin(
    email: string,
  ): Promise<Pick<User, 'id' | 'passwordHash' | 'emailVerifiedAt'> | null> {
    const user = await this.prisma.user.findUnique({
      where: {
        email,
      },
      select: {
        id: true,
        passwordHash: true,
        emailVerifiedAt: true,
      },
    });

    if (!user) return null;

    return user;
  }

  async create({
    email,
    nickname,
    passwordHash,
    emailVerificationToken,
  }: CreateUserInput) {
    try {
      const { tokenHash, expiresAt } = emailVerificationToken;
      return await this.prisma.user.create({
        data: {
          email,
          nickname,
          passwordHash,
          emailVerificationToken: {
            create: {
              tokenHash,
              expiresAt,
            },
          },
        },
        select: { id: true, email: true, nickname: true },
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }

      const matches = await this.prisma.user.findMany({
        where: { OR: [{ email }, { nickname }] },
        select: { email: true },
      });

      if (!matches.length) throw error;
      if (matches.some((user) => user.email === email)) {
        throw new ConflictException({
          statusCode: 409,
          code: RegistrationErrorCode.EmailAlreadyExists,
          message: 'Электронная почта уже используется',
          error: 'Conflict',
        });
      }

      throw new ConflictException({
        statusCode: 409,
        code: RegistrationErrorCode.NicknameAlreadyExists,
        message: 'Никнейм уже занят',
        error: 'Conflict',
      });
    }
  }

  async savePasswordResetToken(
    email: string,
    data: Pick<PasswordResetToken, 'tokenHash' | 'createdAt' | 'expiresAt'>,
  ): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { email, emailVerifiedAt: { not: null } },
      select: { id: true },
    });

    if (!user) return false;

    const { tokenHash, createdAt, expiresAt } = data;
    await this.prisma.passwordResetToken.upsert({
      where: { userId: user.id },
      create: { userId: user.id, tokenHash, createdAt, expiresAt },
      update: { tokenHash, createdAt, expiresAt },
      select: { userId: true },
    });

    return true;
  }

  async verifyUserEmail(tokenHash: string) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const now = new Date();

        const { userId } = await tx.emailVerificationToken.delete({
          where: {
            tokenHash,
            expiresAt: { gt: now },
          },
          select: { userId: true },
        });

        await tx.user.update({
          where: {
            id: userId,
            emailVerifiedAt: null,
          },
          data: { emailVerifiedAt: now },
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new BadRequestException('Ссылка подтверждения недействительна');
      }

      throw error;
    }
  }
}
