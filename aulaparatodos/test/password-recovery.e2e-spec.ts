import 'reflect-metadata';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Logger, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { OAuth2Client } from 'google-auth-library';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles/roles.guard';
import { ProfileController } from '../src/auth/profile.controller';
import { PremiumAccessService } from '../src/donations/premium-access.service';
import { Session } from '../src/auth/session.entity';
import type { PasswordResetPayload } from '../src/notifications-email/interfaces/password-reset-payload.interface';
import {
  passwordChangedTemplate,
  passwordResetTemplate,
} from '../src/notifications-email/templates/email-templates';
import { NotificationsEmailService } from '../src/notifications-email/notifications-email.service';
import { User, UserRole } from '../src/users/user.entity';
import { UsersService } from '../src/users/users.service';

const TEST_SECRET = 'password-recovery-test-secret';
const OLD_PASSWORD = 'ClaveAnterior123!';
const NEW_PASSWORD = 'NuevaClaveSegura123!';
const GENERIC_MESSAGE =
  'Si existe una cuenta con contraseña asociada a ese correo, recibirás un enlace para restablecerla.';

interface ResetClaims {
  sub: string;
  purpose: string;
  fingerprint: string;
  exp: number;
  iat: number;
}

describe('Recuperación de contraseña (e2e sin servicios externos)', () => {
  const ownerId = randomUUID();
  const otherId = randomUUID();
  const googleId = randomUUID();
  const users = new Map<string, User>();
  const sessions = new Map<string, Session>();
  const sendPasswordReset =
    jest.fn<
      (
        email: string,
        payload: PasswordResetPayload,
      ) => Promise<{ messageId: string } | null>
    >();
  const sendPasswordChanged =
    jest.fn<
      (
        email: string,
        payload: { userName: string },
      ) => Promise<{ messageId: string } | null>
    >();
  const jwtService = new JwtService({
    secret: TEST_SECRET,
    signOptions: { algorithm: 'HS256', expiresIn: '2h' },
    verifyOptions: { algorithms: ['HS256'] },
  });
  let app: INestApplication<App> | undefined;
  let originalHash: string;
  let ownerEmail: string;
  let failSessionRevocation = false;
  let failUserLookup = false;
  let replacementHashAfterRead: string | undefined;
  let transactionTail = Promise.resolve();

  const matches = <T extends object>(row: T, where: Partial<T>) =>
    Object.entries(where).every(
      ([key, value]) => row[key as keyof T] === value,
    );

  const userRepository = {
    createQueryBuilder: () => {
      let email: string;
      const builder = {
        addSelect: () => builder,
        where: (_query: string, values: { email: string }) => {
          email = values.email;
          return builder;
        },
        getOne: () => {
          if (failUserLookup)
            return Promise.reject(new Error('Database unavailable'));
          const found = [...users.values()].find(
            (user) => user.email === email,
          );
          const snapshot = found ? structuredClone(found) : null;
          if (found && replacementHashAfterRead) {
            found.passwordHash = replacementHashAfterRead;
            replacementHashAfterRead = undefined;
          }
          return Promise.resolve(snapshot);
        },
      };
      return builder;
    },
    findOne: ({ where }: { where: Partial<User> }) =>
      Promise.resolve(
        structuredClone(
          [...users.values()].find((user) => matches(user, where)) ?? null,
        ),
      ),
    findOneBy: (where: Partial<User>) =>
      Promise.resolve(
        structuredClone(
          [...users.values()].find((user) => matches(user, where)) ?? null,
        ),
      ),
    update: (where: Partial<User>, changes: Partial<User>) => {
      const found = [...users.values()].find((user) => matches(user, where));
      if (found) Object.assign(found, changes);
      return Promise.resolve({ affected: found ? 1 : 0 });
    },
  };
  const sessionRepository = {
    create: (data: Partial<Session>) => Object.assign(new Session(), data),
    save: (data: Session) => {
      data.id ??= randomUUID();
      sessions.set(data.id, structuredClone(data));
      return Promise.resolve(structuredClone(data));
    },
    findOneBy: ({ id, userId }: Pick<Session, 'id' | 'userId'>) =>
      Promise.resolve(
        structuredClone(
          [...sessions.values()].find(
            (session) =>
              session.id === id &&
              session.userId === userId &&
              session.revokedAt === null,
          ) ?? null,
        ),
      ),
    update: (where: { userId: string }, changes: Partial<Session>) => {
      if (failSessionRevocation)
        return Promise.reject(new Error('Session update failed'));
      let affected = 0;
      for (const session of sessions.values()) {
        if (session.userId === where.userId && session.revokedAt === null) {
          Object.assign(session, changes);
          affected++;
        }
      }
      return Promise.resolve({ affected });
    },
  };
  const manager = {
    getRepository: (entity: typeof User | typeof Session) =>
      entity === User ? userRepository : sessionRepository,
  };

  // Repositorios en memoria con transacciones serializadas y rollback; no se abre PostgreSQL.
  async function transaction<T>(
    work: (value: typeof manager) => Promise<T>,
  ): Promise<T> {
    const previous = transactionTail;
    let release!: () => void;
    transactionTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    const previousUsers = structuredClone([...users.entries()]);
    const previousSessions = structuredClone([...sessions.entries()]);
    try {
      return await work(manager);
    } catch (error) {
      users.clear();
      sessions.clear();
      for (const [id, user] of previousUsers) users.set(id, user);
      for (const [id, session] of previousSessions) sessions.set(id, session);
      throw error;
    } finally {
      release();
    }
  }

  function server() {
    if (!app) throw new Error('Falta inicializar la aplicación de prueba.');
    return app.getHttpServer();
  }

  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

  function newSession(userId: string) {
    const session = Object.assign(new Session(), {
      id: randomUUID(),
      userId,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    });
    sessions.set(session.id, session);
    return jwtService.sign({ sub: userId, sid: session.id });
  }

  async function resetToken() {
    await request(server())
      .post('/auth/forgot-password')
      .set('Host', 'untrusted.example.invalid')
      .send({ email: ownerEmail })
      .expect(200, { message: GENERIC_MESSAGE });
    await settle();
    const call = sendPasswordReset.mock.calls.at(-1);
    if (!call) throw new Error('No se preparó el correo de recuperación.');
    return new URL(call[1].resetUrl).searchParams.get('token')!;
  }

  function resign(
    token: string,
    options: {
      claims?: Record<string, unknown>;
      expiresIn?: number;
      audience?: string;
      issuer?: string;
      secret?: string;
    } = {},
  ) {
    const claims = jwtService.decode<ResetClaims>(token);
    return jwtService.sign(
      {
        sub: claims.sub,
        purpose: claims.purpose,
        fingerprint: claims.fingerprint,
        ...options.claims,
      },
      {
        expiresIn: options.expiresIn ?? 900,
        audience: options.audience ?? 'password-reset',
        issuer: options.issuer ?? 'aula-para-todos',
        jwtid: randomBytes(32).toString('hex'),
        secret: options.secret ?? TEST_SECRET,
      },
    );
  }

  function resetBody(token: string, password = NEW_PASSWORD) {
    return { token, password, confirmPassword: password };
  }

  beforeAll(async () => {
    originalHash = await bcrypt.hash(OLD_PASSWORD, 4);
    const fixture = await Test.createTestingModule({
      controllers: [AuthController, ProfileController],
      providers: [
        AuthService,
        UsersService,
        JwtAuthGuard,
        RolesGuard,
        { provide: JwtService, useValue: jwtService },
        {
          provide: ConfigService,
          useValue: new ConfigService({
            JWT_SECRET: TEST_SECRET,
            FRONTEND_ORIGIN: 'http://localhost:3000',
          }),
        },
        { provide: OAuth2Client, useValue: {} },
        {
          provide: PremiumAccessService,
          useValue: { hasPremiumAccess: () => Promise.resolve(false) },
        },
        {
          provide: NotificationsEmailService,
          useValue: {
            sendPasswordReset,
            sendPasswordChanged,
            sendLoginAlert: () => Promise.resolve(null),
          },
        },
        { provide: getRepositoryToken(User), useValue: userRepository },
        {
          provide: getRepositoryToken(Session),
          useValue: { ...sessionRepository, manager: { transaction } },
        },
      ],
    }).compile();
    app = fixture.createNestApplication<INestApplication<App>>({
      logger: false,
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  beforeEach(() => {
    app!.get(ConfigService).set('FRONTEND_ORIGIN', 'http://localhost:3000');
    users.clear();
    sessions.clear();
    transactionTail = Promise.resolve();
    failSessionRevocation = false;
    failUserLookup = false;
    replacementHashAfterRead = undefined;
    ownerEmail = 'owner-' + randomUUID() + '@example.invalid';
    const records = [
      {
        id: ownerId,
        email: ownerEmail,
        passwordHash: originalHash,
      },
      {
        id: otherId,
        email: 'other@example.invalid',
        passwordHash: originalHash,
      },
      { id: googleId, email: 'google@example.invalid', passwordHash: null },
    ];
    for (const row of records) {
      users.set(
        row.id,
        Object.assign(new User(), {
          ...row,
          name: 'Usuario de prueba',
          role: UserRole.ALUMNO,
          lastName: null,
          phoneCountryCode: null,
          phone: null,
          birthDate: null,
          googleId: row.id === googleId ? 'google-fixture-id' : null,
        }),
      );
    }
    sendPasswordReset
      .mockReset()
      .mockResolvedValue({ messageId: 'reset-fixture' });
    sendPasswordChanged
      .mockReset()
      .mockResolvedValue({ messageId: 'changed-fixture' });
  });

  afterEach(async () => {
    await settle();
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('envía un enlace de 15 minutos al origen configurado y nunca devuelve el token', async () => {
    const token = await resetToken();
    const [email, payload] = sendPasswordReset.mock.calls[0];
    expect(email).toBe(ownerEmail);
    expect(payload.expiresInMinutes).toBe(15);
    expect(new URL(payload.resetUrl).origin).toBe('http://localhost:3000');
    expect(new URL(payload.resetUrl).pathname).toBe('/reset-password');
    const claims = jwtService.verify<ResetClaims>(token, {
      audience: 'password-reset',
      issuer: 'aula-para-todos',
    });
    expect(claims.sub).toBe(ownerId);
    expect(claims.purpose).toBe('password-reset');
    expect(claims.exp - claims.iat).toBe(900);
    expect(JSON.stringify(claims)).not.toContain(originalHash);
    expect(claims).not.toHaveProperty('passwordHash');
    expect(claims).not.toHaveProperty('email');
    expect([...sessions.values()]).toHaveLength(0);
  });

  it.each(['missing@example.invalid', 'google@example.invalid'])(
    'mantiene la misma respuesta para %s sin crear contraseñas ni enviar enlaces',
    async (email) => {
      await request(server())
        .post('/auth/forgot-password')
        .send({ email })
        .expect(200, { message: GENERIC_MESSAGE });
      await settle();
      expect(sendPasswordReset).not.toHaveBeenCalled();
      expect(users.get(googleId)!.passwordHash).toBeNull();
    },
  );

  it('limita a un envío por correo por minuto, incluso cambiando mayúsculas', async () => {
    await resetToken();
    await request(server())
      .post('/auth/forgot-password')
      .send({ email: ownerEmail.toUpperCase() })
      .expect(200, { message: GENERIC_MESSAGE });
    await settle();
    expect(sendPasswordReset).toHaveBeenCalledTimes(1);
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    await request(server())
      .post('/auth/forgot-password')
      .send({ email: ownerEmail })
      .expect(200);
    await settle();
    expect(sendPasswordReset).toHaveBeenCalledTimes(2);
  });

  it.each([
    { email: 'invalid' },
    {},
    { email: 'valid@example.invalid', role: 'admin' },
  ])('rechaza solicitudes de recuperación inválidas: %j', async (body) => {
    await request(server())
      .post('/auth/forgot-password')
      .send(body)
      .expect(400);
    expect(sendPasswordReset).not.toHaveBeenCalled();
  });

  it('actualiza el hash, revoca las sesiones anteriores y permite el nuevo login', async () => {
    const oldToken = newSession(ownerId);
    newSession(ownerId);
    const otherToken = newSession(otherId);
    const token = await resetToken();
    await request(server())
      .post('/auth/reset-password')
      .send(resetBody(token))
      .expect(200);
    expect(
      await bcrypt.compare(NEW_PASSWORD, users.get(ownerId)!.passwordHash!),
    ).toBe(true);
    expect(bcrypt.getRounds(users.get(ownerId)!.passwordHash!)).toBe(12);
    expect(users.get(ownerId)!.role).toBe(UserRole.ALUMNO);
    expect(users.get(otherId)!.passwordHash).toBe(originalHash);
    await request(server())
      .get('/users/me')
      .set('Authorization', 'Bearer ' + oldToken)
      .expect(401);
    await request(server())
      .get('/users/me')
      .set('Authorization', 'Bearer ' + otherToken)
      .expect(200);
    await request(server())
      .post('/auth/login')
      .send({ email: ownerEmail, password: OLD_PASSWORD })
      .expect(401);
    const loggedIn = await request(server())
      .post('/auth/login')
      .send({ email: ownerEmail, password: NEW_PASSWORD })
      .expect(200);
    const body = loggedIn.body as { access_token: string };
    await request(server())
      .get('/users/me')
      .set('Authorization', 'Bearer ' + body.access_token)
      .expect(200);
    expect(sendPasswordChanged).toHaveBeenCalledWith(ownerEmail, {
      userName: 'Usuario de prueba',
    });
  });

  it('rechaza el enlace después de utilizarlo', async () => {
    const token = await resetToken();
    await request(server())
      .post('/auth/reset-password')
      .send(resetBody(token))
      .expect(200);
    await request(server())
      .post('/auth/reset-password')
      .send(resetBody(token))
      .expect(400);
  });

  it('invalida todos los enlaces anteriores al cambiar la contraseña', async () => {
    const first = await resetToken();
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    const second = await resetToken();
    expect(second).not.toBe(first);
    await request(server())
      .post('/auth/reset-password')
      .send(resetBody(first))
      .expect(200);
    await request(server())
      .post('/auth/reset-password')
      .send(resetBody(second))
      .expect(400);
  });

  it('acepta una sola solicitud cuando el mismo enlace se utiliza simultáneamente', async () => {
    const token = await resetToken();
    const responses = await Promise.all([
      request(server())
        .post('/auth/reset-password')
        .send(resetBody(token, 'PrimeraClave123!')),
      request(server())
        .post('/auth/reset-password')
        .send(resetBody(token, 'SegundaClave123!')),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 400,
    ]);
    expect(sendPasswordChanged).toHaveBeenCalledTimes(1);
  });

  it.each([
    { expiresIn: -1 },
    { secret: 'incorrect-test-signing-secret' },
    { audience: 'other-purpose' },
    { issuer: 'other-issuer' },
    { claims: { purpose: 'login' } },
    { claims: { sub: 'not-a-uuid' } },
    { claims: { fingerprint: 'invalid' } },
  ])(
    'rechaza tokens inválidos, vencidos o de otro propósito: %j',
    async (options) => {
      const original = await resetToken();
      await request(server())
        .post('/auth/reset-password')
        .send(resetBody(resign(original, options)))
        .expect(400);
      expect(users.get(ownerId)!.passwordHash).toBe(originalHash);
    },
  );

  it('no permite intercambiar un JWT de acceso con un token de recuperación', async () => {
    const accessToken = newSession(ownerId);
    await request(server())
      .post('/auth/reset-password')
      .send(resetBody(accessToken))
      .expect(400);
    const recoveryToken = await resetToken();
    await request(server())
      .get('/users/me')
      .set('Authorization', 'Bearer ' + recoveryToken)
      .expect(401);
  });

  it.each(['email', 'passwordHash', 'deleted'])(
    'invalida el enlace si cambia la cuenta: %s',
    async (change) => {
      const token = await resetToken();
      if (change === 'deleted') users.delete(ownerId);
      else if (change === 'email')
        users.get(ownerId)!.email = 'changed@example.invalid';
      else
        users.get(ownerId)!.passwordHash = await bcrypt.hash(
          'OtraClaveValida123!',
          4,
        );
      await request(server())
        .post('/auth/reset-password')
        .send(resetBody(token))
        .expect(400);
    },
  );

  it.each([
    { password: 'short', confirmPassword: 'short' },
    { password: NEW_PASSWORD, confirmPassword: 'NoCoincide123!' },
    { password: 'á'.repeat(37), confirmPassword: 'á'.repeat(37) },
    { password: NEW_PASSWORD },
    { password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD, role: 'admin' },
  ])('valida la contraseña y su confirmación: %j', async (values) => {
    const token = await resetToken();
    await request(server())
      .post('/auth/reset-password')
      .send({ token, ...values })
      .expect(400);
    expect(users.get(ownerId)!.passwordHash).toBe(originalHash);
  });

  it('revierte el cambio si falla la revocación de sesiones', async () => {
    newSession(ownerId);
    const token = await resetToken();
    failSessionRevocation = true;
    await request(server())
      .post('/auth/reset-password')
      .send(resetBody(token))
      .expect(500);
    expect(users.get(ownerId)!.passwordHash).toBe(originalHash);
    expect(
      [...sessions.values()].every((session) => session.revokedAt === null),
    ).toBe(true);
    failSessionRevocation = false;
    await request(server())
      .post('/auth/reset-password')
      .send(resetBody(token))
      .expect(200);
  });

  it('rechaza un login cuya contraseña cambió mientras se verificaba', async () => {
    replacementHashAfterRead = await bcrypt.hash(NEW_PASSWORD, 4);
    await request(server())
      .post('/auth/login')
      .send({ email: ownerEmail, password: OLD_PASSWORD })
      .expect(401);
    expect(sessions.size).toBe(0);
  });

  it('no revela errores de consulta o de correo al solicitar la recuperación', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    failUserLookup = true;
    await request(server())
      .post('/auth/forgot-password')
      .send({ email: ownerEmail })
      .expect(200, { message: GENERIC_MESSAGE });
    await settle();
    expect(sendPasswordReset).not.toHaveBeenCalled();
  });

  it('mantiene la respuesta genérica si falla el envío del enlace', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    sendPasswordReset.mockRejectedValueOnce(new Error('Mail unavailable'));
    await request(server())
      .post('/auth/forgot-password')
      .send({ email: ownerEmail })
      .expect(200, { message: GENERIC_MESSAGE });
    await settle();
  });

  it.each(['http://public.example.invalid', 'javascript:alert(1)'])(
    'no envía enlaces a un origen inseguro: %s',
    async (origin) => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      app!.get(ConfigService).set('FRONTEND_ORIGIN', origin);
      await request(server())
        .post('/auth/forgot-password')
        .send({ email: ownerEmail })
        .expect(200, { message: GENERIC_MESSAGE });
      await settle();
      expect(sendPasswordReset).not.toHaveBeenCalled();
    },
  );

  it('escapa nombres y enlaces en los correos de recuperación y confirmación', () => {
    const userName = '<img src=x onerror="alert(1)">';
    const html = passwordResetTemplate({
      userName,
      resetUrl: 'https://example.invalid/reset?token=a&other="b"',
      expiresInMinutes: 15,
    });
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img');
    expect(html).toContain('&amp;other=&quot;b&quot;');
    expect(passwordChangedTemplate({ userName })).not.toContain('<img');
  });
});
