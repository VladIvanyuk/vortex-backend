import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../configure-app';

describe('Проверка готовности API', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  it('Проверяет доступность PostgreSQL', () =>
    request(app.getHttpServer() as Server)
      .get('/api/v1/health')
      .expect(200, { status: 'ok', database: 'up' }));
  it('Скрывает документацию в тестовом режиме', () =>
    request(app.getHttpServer() as Server)
      .get('/api/docs-json')
      .expect(404));
});
