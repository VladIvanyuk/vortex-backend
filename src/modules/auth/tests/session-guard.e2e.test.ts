import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { Public } from '../../../common/decorators/public.decorator';
import { configureApp } from '../../../configure-app';
import { AuthService } from '../auth.service';

@Controller('test-access')
class AccessController {
  @Get()
  protectedRoute() {
    return { available: true };
  }

  @Get('public')
  @Public()
  publicRoute() {
    return { available: true };
  }
}

describe('Защита маршрутов по умолчанию', () => {
  const path = '/api/v1/test-access';
  const cookie = `vortex_session=${'a'.repeat(43)}`;
  const resolveSession = jest.fn();
  let app: INestApplication;
  let server: Server;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [AccessController],
    })
      .overrideProvider(AuthService)
      .useValue({ resolveSession })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
  });

  beforeEach(() => {
    resolveSession.mockReset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('Закрывает новый маршрут без явного указания Guard', async () => {
    const response = await request(server).get(path).expect(401);
    expect(response.body).toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('Пропускает пользователя после одной проверки сессии', async () => {
    resolveSession.mockResolvedValueOnce({
      user: { id: 1, nickname: 'Player', email: 'player@example.invalid' },
    });
    await request(server)
      .get(path)
      .set('Cookie', cookie)
      .expect(200, { available: true });
    expect(resolveSession).toHaveBeenCalledTimes(1);
    expect(resolveSession).toHaveBeenCalledWith('a'.repeat(43), true);
  });

  it('При ошибке продления возвращает 500 без обновления cookie', async () => {
    resolveSession.mockRejectedValueOnce(new Error('Сбой записи'));
    const response = await request(server)
      .get(path)
      .set('Cookie', cookie)
      .expect(500);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).not.toContain('Сбой записи');
  });

  it('На открытом маршруте не проверяет даже переданный токен', async () => {
    const url = `${path}/public`;
    await request(server).get(url).expect(200);
    await request(server).get(url).set('Cookie', cookie).expect(200);
    expect(resolveSession).not.toHaveBeenCalled();
  });

  it.each(['login', 'logout'])(
    'Для %s без Origin сохраняет отказ 403',
    async (action) => {
      await request(server).post(`/api/v1/auth/${action}`).expect(403);
      expect(resolveSession).not.toHaveBeenCalled();
    },
  );
});
