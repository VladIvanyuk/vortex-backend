import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { VerificationEmailService } from '../services/verification-email.service';

describe('Конфликты при регистрации', () => {
  let app: INestApplication;
  const email = 'player@example.com';
  const other = 'other@example.com';
  const password = 'Test-only-123';
  const input = {
    email,
    nickname: 'Player',
    password,
    confirmPassword: password,
  };
  const user = { create: jest.fn(), findMany: jest.fn() };
  const sendVerificationEmail = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({ user })
      .overrideProvider(VerificationEmailService)
      .useValue({ sendVerificationEmail })
      .compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('Отклоняет разные пароли до записи пользователя', async () => {
    user.create.mockClear();
    const response = await request(app.getHttpServer() as Server)
      .post('/api/v1/auth/register')
      .send({ ...input, confirmPassword: 'Другой пароль' })
      .expect(400);

    expect(response.body).toEqual({
      statusCode: 400,
      message: 'Пароли не совпадают',
      error: 'Bad Request',
    });
    expect(user.create).not.toHaveBeenCalled();
  });

  it.each([
    {
      conflict: 'почта занята',
      matches: [email],
      code: 'EMAIL_ALREADY_EXISTS',
    },
    {
      conflict: 'никнейм занят',
      matches: [other],
      code: 'NICKNAME_ALREADY_EXISTS',
    },
    {
      conflict: 'заняты оба поля',
      matches: [other, email],
      code: 'EMAIL_ALREADY_EXISTS',
    },
  ])('Возвращает ожидаемый код, если $conflict', async ({ matches, code }) => {
    sendVerificationEmail.mockClear();
    user.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: Prisma.prismaVersion.client,
      }),
    );
    user.findMany.mockResolvedValueOnce(matches.map((email) => ({ email })));

    const response = await request(app.getHttpServer() as Server)
      .post('/api/v1/auth/register')
      .send(input)
      .expect(409);

    const { message, ...details } = response.body as Record<string, unknown>;
    expect(message).toMatch(/\S/);
    expect(sendVerificationEmail).not.toHaveBeenCalled();
    expect(details).toEqual({
      statusCode: 409,
      code,
      error: 'Conflict',
    });
  });
});
