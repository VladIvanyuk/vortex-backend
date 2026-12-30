import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { BusinessExceptionFilter } from '../../../common/filters/business-exception.filter';
import { validateEnv } from '../../../config/env.validation';
import { configureApp } from '../../../configure-app';
import { AuthController } from '../auth.controller';
import { AuthService } from '../auth.service';
import { InvalidCredentialsError } from '../errors/auth.errors';
import { SessionCookieService } from '../services/session-cookie.service';
import { LoginAccessStatusCode } from '../types/login-access-status-code.enum';

describe('Вход через HTTP', () => {
  const path = '/api/v1/auth/login';
  const email = 'player@example.com';
  const password = ' x ';
  const origin = 'http://localhost';
  const login = jest.fn<ReturnType<AuthService['login']>, [string, string]>();
  let app: INestApplication;
  let server: Server;

  async function start(mode: 'test' | 'production') {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        SessionCookieService,
        { provide: APP_FILTER, useClass: BusinessExceptionFilter },
        { provide: AuthService, useValue: { login } },
        {
          provide: ConfigService,
          useValue: new ConfigService(
            validateEnv({ NODE_ENV: mode, POSTGRES_PASSWORD: 'test' }),
          ),
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
  }

  beforeEach(() => {
    login.mockReset();
  });

  afterEach(async () => {
    await app.close();
  });

  function post() {
    return request(server).post(path).set('Origin', origin);
  }

  it.each(['test', 'production'] as const)(
    'Выдаёт только cookie со сроком сессии в среде %s',
    async (mode) => {
      await start(mode);
      const token = 'a'.repeat(43);
      const expiresAt = new Date(Date.now() + 86_400_000);
      login.mockResolvedValueOnce({
        allowed: true,
        session: { token, expiresAt },
      });

      const response = await post()
        .send({ email: `  ${email}  `, password })
        .expect(204);

      const { headers } = response;
      expect(headers['access-control-allow-origin']).toBeUndefined();
      expect(headers['access-control-allow-credentials']).toBeUndefined();
      expect(login).toHaveBeenCalledTimes(1);
      expect(login).toHaveBeenCalledWith(email, password);
      expect(response.text).toBe('');
      const cookies = response.get('Set-Cookie') ?? [];
      expect(cookies).toHaveLength(1);
      const [pair, ...attributes] = cookies[0].split(/;\s*/);
      expect(pair).toBe(`vortex_session=${token}`);
      expect(attributes.sort()).toEqual(
        [
          'HttpOnly',
          'Path=/',
          'SameSite=Lax',
          `Expires=${expiresAt.toUTCString()}`,
          ...(mode === 'production' ? ['Secure'] : []),
        ].sort(),
      );
    },
  );

  it.each([
    {
      reason: 'неверные данные',
      code: LoginAccessStatusCode.InvalidCredentials,
      statusCode: 401,
      error: 'Unauthorized',
    },
    {
      reason: 'почта не подтверждена',
      code: LoginAccessStatusCode.EmailNotVerified,
      statusCode: 403,
      error: 'Forbidden',
    },
  ])('Сохраняет cookie ($reason)', async (failure) => {
    const { code, statusCode, error } = failure;
    await start('test');
    login.mockResolvedValueOnce({ allowed: false, code });
    const response = await post()
      .set('Cookie', 'vortex_session=previous')
      .send({ email, password })
      .expect(statusCode);

    expect(login).toHaveBeenCalledTimes(1);
    expect(response.headers['set-cookie']).toBeUndefined();
    const { message, ...details } = response.body as Record<string, unknown>;
    expect(message).toMatch(/\S/);
    expect(details).toEqual({ statusCode, code, error });
  });

  it.each([
    ['неверная почта', { email: 'bad', password }],
    ['нет почты', { password }],
    ['нет пароля', { email }],
    ['пустой пароль', { email, password: '' }],
    ['пароль числом', { email, password: 123 }],
    ['лишнее поле', { email, password, userId: 42 }],
  ])('Отклоняет запрос до входа (%s)', async (_, input) => {
    await start('test');
    const response = await post().send(input).expect(400);
    const { message, ...details } = response.body as Record<string, unknown>;
    expect(message).toBeInstanceOf(Array);
    expect(details).toEqual({ statusCode: 400, error: 'Bad Request' });
    expect(login).not.toHaveBeenCalled();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it.each([
    undefined,
    'null',
    'http://localhost.evil.test',
    'http://localhost:3000',
    'http://localhost:3001',
  ])('Отклоняет недоверенный Origin (%s) до входа', async (value) => {
    await start('test');
    const req = request(server).post(path);
    if (value) req.set('Origin', value);
    const response = await req.send({ email, password }).expect(403);
    expect(login).not.toHaveBeenCalled();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('Не разрешает вход с другого источника при запросе OPTIONS', async () => {
    await start('test');
    const { headers } = await request(server)
      .options(path)
      .set('Origin', 'https://other.example')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(headers['access-control-allow-origin']).toBeUndefined();
    expect(headers['access-control-allow-credentials']).toBeUndefined();
    expect(headers['access-control-allow-methods']).toBeUndefined();
    expect(login).not.toHaveBeenCalled();
  });

  it('Проверяет Origin до валидации полей', async () => {
    await start('test');
    const response = await request(server).post(path).send({}).expect(403);
    expect(login).not.toHaveBeenCalled();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('Исключает внутренние поля бизнес-ошибки из ответа', async () => {
    await start('test');
    const failure = Object.assign(new InvalidCredentialsError(), {
      details: 'Внутренние данные',
      cause: new Error('Причина отказа'),
    });
    login.mockRejectedValueOnce(failure);
    const response = await post().send({ email, password }).expect(401);
    expect(response.body).toEqual({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Неверная почта или пароль',
      error: 'Unauthorized',
    });
  });

  it('При сбое сервиса не выдаёт cookie и скрывает детали', async () => {
    await start('test');
    login.mockRejectedValueOnce(new Error('Внутренняя ошибка записи'));
    const response = await post().send({ email, password }).expect(500);
    expect(login).toHaveBeenCalledTimes(1);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).not.toContain('Внутренняя ошибка записи');
  });
});
