import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma, type User } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { RegistrationErrorCode } from './types/registration-error-code.enum';

type CreateUserInput = Pick<User, 'nickname' | 'email' | 'passwordHash'>;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async create({ email, nickname, passwordHash }: CreateUserInput) {
    try {
      return await this.prisma.user.create({
        data: { email, nickname, passwordHash },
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
}
