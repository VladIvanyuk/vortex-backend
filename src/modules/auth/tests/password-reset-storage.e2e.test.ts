import 'dotenv/config';
import { randomBytes, randomInt } from 'node:crypto';
import { Client } from 'pg';
import { databaseUrl } from '../../../config/env.validation';

describe('Хранение токенов сброса пароля в PostgreSQL', () => {
  const db = new Client({
    connectionString: databaseUrl(process.env),
    connectionTimeoutMillis: 3000,
  });
  const expiresAt = new Date('2030-01-02T03:04:05.678Z');
  const hash = () => randomBytes(32).toString('hex');
  let userId: number;

  async function createUser() {
    // Отрицательные ID не меняют счётчик пользователей в локальной базе.
    const id = -randomInt(1, 2147483647);
    await db.query(
      `INSERT INTO "User" (id, email, nickname, "passwordHash", "updatedAt")
       VALUES ($1, $2, $3, 'test-only', NOW())`,
      [id, `reset${id}@example.invalid`, `reset${id}`],
    );
    return id;
  }

  function insertToken(id: number, tokenHash: string) {
    return db.query(
      `INSERT INTO "PasswordResetToken" ("userId", "tokenHash", "expiresAt")
       VALUES ($1, $2, $3)`,
      [id, tokenHash, expiresAt.toISOString()],
    );
  }

  beforeAll(async () => {
    await db.connect();
  });

  beforeEach(async () => {
    await db.query('BEGIN');
    await db.query("SET LOCAL TIME ZONE 'UTC'");
    userId = await createUser();
  });

  afterEach(async () => {
    await db.query('ROLLBACK');
  });

  afterAll(async () => {
    await db.end();
  });

  it('Хранит только ID владельца, хеш и две даты', async () => {
    const tokenHash = hash();
    await insertToken(userId, tokenHash);
    const result = await db.query(
      `SELECT "userId", "tokenHash", "createdAt" IS NOT NULL AS stamped,
              "expiresAt" = $2 AS exact,
              ARRAY(SELECT jsonb_object_keys(to_jsonb(t)) ORDER BY 1) AS fields
       FROM "PasswordResetToken" t WHERE "tokenHash" = $1`,
      [tokenHash, expiresAt.toISOString()],
    );

    expect(result.rows).toEqual([
      {
        userId,
        tokenHash,
        stamped: true,
        exact: true,
        fields: ['createdAt', 'expiresAt', 'tokenHash', 'userId'],
      },
    ]);
  });

  it('Отклоняет второй токен одного пользователя', async () => {
    await insertToken(userId, hash());
    await expect(insertToken(userId, hash())).rejects.toMatchObject({
      code: '23505',
      constraint: 'PasswordResetToken_pkey',
    });
  });

  it('Не позволяет привязать тот же хеш к другому пользователю', async () => {
    const otherId = await createUser();
    const tokenHash = hash();
    await insertToken(userId, tokenHash);
    await expect(insertToken(otherId, tokenHash)).rejects.toMatchObject({
      code: '23505',
      constraint: 'PasswordResetToken_tokenHash_key',
    });
  });

  it('Отклоняет токен несуществующего пользователя', async () => {
    await db.query('DELETE FROM "User" WHERE id = $1', [userId]);
    await expect(insertToken(userId, hash())).rejects.toMatchObject({
      code: '23503',
      constraint: 'PasswordResetToken_userId_fkey',
    });
  });

  it('Удаляет токен вместе с владельцем', async () => {
    await insertToken(userId, hash());
    await db.query('DELETE FROM "User" WHERE id = $1', [userId]);
    const result = await db.query(
      'SELECT 1 FROM "PasswordResetToken" WHERE "userId" = $1',
      [userId],
    );
    expect(result.rows).toHaveLength(0);
  });
});
