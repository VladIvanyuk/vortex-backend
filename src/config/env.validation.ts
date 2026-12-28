import { z } from 'zod';

const port = z.coerce.number().int().min(1).max(65535);
const database = z.object({
  POSTGRES_HOST: z.string().min(1).default('127.0.0.1'),
  POSTGRES_PORT: port.default(5432),
  POSTGRES_USER: z.string().min(1).default('vortex'),
  POSTGRES_DB: z.string().min(1).default('vortex'),
  POSTGRES_PASSWORD: z.string().min(1),
});

export function databaseUrl(env: NodeJS.ProcessEnv): string {
  const db = database.parse(env);
  const url = new URL('postgresql://localhost');
  url.hostname = db.POSTGRES_HOST;
  url.port = String(db.POSTGRES_PORT);
  url.username = db.POSTGRES_USER;
  url.password = db.POSTGRES_PASSWORD;
  url.pathname = encodeURIComponent(db.POSTGRES_DB);
  return url.href;
}

const hours = z.coerce.number().int().positive();
const session = z
  .object({
    SESSION_TTL_HOURS: hours.default(24),
    SESSION_REFRESH_THRESHOLD_HOURS: hours.default(12),
    SESSION_MAX_LIFETIME_HOURS: hours.default(168),
  })
  .refine(
    (s) =>
      s.SESSION_REFRESH_THRESHOLD_HOURS < s.SESSION_TTL_HOURS &&
      s.SESSION_TTL_HOURS <= s.SESSION_MAX_LIFETIME_HOURS,
    'Порог продления должен быть меньше срока сессии, а срок не больше максимума',
  )
  .transform((s) => ({
    ttl: s.SESSION_TTL_HOURS * 3_600_000,
    threshold: s.SESSION_REFRESH_THRESHOLD_HOURS * 3_600_000,
    maxLifetime: s.SESSION_MAX_LIFETIME_HOURS * 3_600_000,
  }));

const app = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: port.default(3001),
  FRONTEND_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .transform((value) => new URL(value).origin)
    .default('http://localhost:3000'),
  SMTP_HOST: z.union([z.hostname(), z.ipv4(), z.ipv6()]).default('127.0.0.1'),
  SMTP_PORT: port.default(1025),
  SMTP_FROM: z.email().default('noreply@vortex.test'),
});

export function validateEnv(env: NodeJS.ProcessEnv) {
  return {
    ...app.parse(env),
    SESSION: session.parse(env),
    DATABASE_URL: databaseUrl(env),
  };
}

export type Environment = ReturnType<typeof validateEnv>;
