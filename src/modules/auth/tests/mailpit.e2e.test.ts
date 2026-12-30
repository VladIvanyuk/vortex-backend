import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { z } from 'zod';
import { AppModule } from '../../../app.module';
import type { Environment } from '../../../config/env.validation';
import { configureApp } from '../../../configure-app';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AuthService } from '../auth.service';
import { VerificationEmailService } from '../services/verification-email.service';

// Проверяем локальный ящик после регистрации через браузер.
const email = process.env.MAILPIT_EMAIL;
const checkDelivery = email ? it : it.skip;
const checkReset = process.env.MAILPIT_RESET === '1' ? it : it.skip;
const address = z.object({ Address: z.string() });
const summary = z.object({ ID: z.string(), To: z.array(address) });
const inbox = z.object({ messages: z.array(summary) });
const message = z.object({
  From: address,
  To: z.array(address),
  Subject: z.string(),
  Text: z.string(),
});

async function readMailpit(path: string): Promise<unknown> {
  const response = await fetch('http://127.0.0.1:8025/api/v1/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) throw new Error(`Ошибка Mailpit, HTTP ${response.status}`);
  return response.json();
}

async function findMessages(recipient: string) {
  const query = encodeURIComponent('to:' + recipient);
  const { messages } = inbox.parse(await readMailpit('search?query=' + query));
  const isRecipient = (to: z.infer<typeof address>) => to.Address === recipient;
  return messages.filter((item) => item.To.some(isRecipient));
}

checkDelivery('Mailpit получает одно письмо от VORTEX', async () => {
  const recipient = z.email().parse(email);
  const matches = await findMessages(recipient);
  expect(matches.length).toBe(1);

  const id = encodeURIComponent(matches[0].ID);
  const mail = message.parse(await readMailpit('message/' + id));
  const site = process.env.FRONTEND_ORIGIN ?? 'http://localhost';
  const sender = process.env.SMTP_FROM ?? 'noreply@vortex.test';
  const prefix = new URL(site).origin + '/verify-email#token=';
  const words = mail.Text.split(/\s+/);
  const links = words.filter((part) => part.startsWith(prefix));

  // Не выводим текст письма и действующий токен при сбое теста.
  expect(mail.To).toEqual([{ Address: recipient }]);
  expect(mail.From.Address).toBe(sender);
  expect(mail.Subject.includes('VORTEX')).toBe(true);
  expect(mail.Text.includes('24 часа')).toBe(true);
  expect(links.length).toBe(1);
  const token = links[0].slice(prefix.length);
  expect(/^[A-Za-z0-9_-]{43}$/.test(token)).toBe(true);
  expect(mail.Subject.includes(token)).toBe(false);
  expect(mail.Text.replace(links[0], '').includes(token)).toBe(false);
});

async function waitForResetMail(recipient: string, seen: Set<string>) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const messages = await findMessages(recipient);
    const next = messages.find((item) => !seen.has(item.ID));
    if (next) {
      const path = 'message/' + encodeURIComponent(next.ID);
      return { id: next.ID, mail: message.parse(await readMailpit(path)) };
    }
    await delay(100);
  }
  throw new Error('В Mailpit не появилось новое письмо восстановления');
}

checkReset(
  'Восстановление пароля через HTTP, PostgreSQL и Mailpit',
  async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    const config = app.get(ConfigService<Environment, true>);
    const prisma = app.get(PrismaService);
    const auth = app.get(AuthService);
    const reset = jest.spyOn(auth, 'requestPasswordReset');
    const mailer = app.get(VerificationEmailService);
    const send = jest.spyOn(mailer, 'sendPasswordResetEmail');
    const suffix = randomBytes(6).toString('hex');
    const verified = 'v' + suffix + '@example.invalid';
    const unverified = 'u' + suffix + '@example.invalid';
    const unknown = 'x' + suffix + '@example.invalid';
    const ids: number[] = [];

    try {
      expect(config.get('SMTP_HOST')).toBe('127.0.0.1');
      expect(config.get('SMTP_PORT')).toBe(1025);
      configureApp(app);
      await app.init();
      const server = app.getHttpServer() as Server;
      const site = config.get('FRONTEND_ORIGIN', { infer: true });
      const prefix = site + '/reset-password#token=';

      for (const recipient of [verified, unverified]) {
        const user = await prisma.user.create({
          data: {
            email: recipient,
            nickname: recipient.split('@')[0],
            passwordHash: 'test-only',
            emailVerifiedAt: recipient === verified ? new Date() : null,
          },
          select: { id: true },
        });
        ids.push(user.id);
      }

      async function submit(recipient: string) {
        reset.mockClear();
        const response = await request(server)
          .post('/api/v1/auth/forgot-password')
          .send({ email: recipient })
          .expect(202);
        expect(response.text).toBe('');
        expect(response.headers['set-cookie']).toBeUndefined();
        // Дожидаемся реального запроса к БД, который продолжается после 202.
        expect(reset).toHaveBeenCalledTimes(1);
        const result = reset.mock.results[0];
        if (result?.type !== 'return') {
          throw new Error('Сервис восстановления не принял запрос');
        }
        await result.value;
      }

      await submit(unknown);
      await submit(unverified);
      expect(send.mock.calls.length).toBe(0);
      const seen = new Set<string>();
      let latestToken = '';
      let previousHash: string | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        await submit(verified);
        const { id, mail } = await waitForResetMail(verified, seen);
        seen.add(id);
        expect(mail.To).toEqual([{ Address: verified }]);
        expect(mail.From.Address).toBe(config.get('SMTP_FROM'));
        expect(mail.Subject === 'VORTEX — Восстановление пароля').toBe(true);
        expect(mail.Text.includes('30 минут')).toBe(true);
        const words = mail.Text.split(/\s+/);
        const links = words.filter((word) => word.startsWith(prefix));
        expect(links.length).toBe(1);
        const token = links[0].slice(prefix.length);
        expect(/^[A-Za-z0-9_-]{43}$/.test(token)).toBe(true);
        const hash = createHash('sha256').update(token).digest('hex');
        const row = await prisma.passwordResetToken.findUniqueOrThrow({
          where: { userId: ids[0] },
        });
        expect(row.tokenHash === hash).toBe(true);
        expect(row.tokenHash === previousHash).toBe(false);
        const ttl = row.expiresAt.getTime() - row.createdAt.getTime();
        expect(ttl).toBe(1_800_000);
        previousHash = hash;
        latestToken = token;
      }
      expect(send.mock.calls.length).toBe(2);
      expect(await findMessages(verified)).toHaveLength(2);
      expect(await findMessages(unverified)).toHaveLength(0);
      expect(await findMessages(unknown)).toHaveLength(0);

      const password = randomBytes(16).toString('hex');
      await request(server)
        .post('/api/v1/auth/reset-password')
        .send({ token: latestToken, password, confirmPassword: password })
        .expect(204);
      const { mail } = await waitForResetMail(verified, seen);
      expect(mail.To).toEqual([{ Address: verified }]);
      expect(mail.Subject === 'VORTEX — Пароль изменён').toBe(true);
      expect(mail.Text.includes('сессия завершена')).toBe(true);
      expect(mail.Text.includes(latestToken)).toBe(false);
      expect(mail.Text.includes(password)).toBe(false);
      expect(await findMessages(verified)).toHaveLength(3);
    } finally {
      reset.mockRestore();
      send.mockRestore();
      try {
        if (ids.length) {
          await prisma.user.deleteMany({ where: { id: { in: ids } } });
        }
      } finally {
        await app.close();
      }
    }
  },
  30000,
);
