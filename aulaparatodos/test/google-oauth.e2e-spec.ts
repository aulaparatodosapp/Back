import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import { LoginTicket, OAuth2Client } from 'google-auth-library';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { UserRole } from '../src/users/user.entity';
import { UsersService } from '../src/users/users.service';
import {
  GOOGLE_OAUTH_COOKIE_NAME,
  googleOAuthCookieOptions,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from '../src/auth/auth-cookies';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth/jwt-auth.guard';
import { Session } from '../src/auth/session.entity';

interface TestUser {
  id: string;
  name: string;
  lastName: string | null;
  email: string;
  phoneCountryCode: string | null;
  phone: string | null;
  birthDate: string | null;
  passwordHash: string | null;
  googleId: string | null;
  role: UserRole;
}

type TestSession = Pick<Session, 'id' | 'userId' | 'expiresAt' | 'revokedAt'>;
const FRONTEND = 'http://localhost:3000';
const CALLBACK = 'http://localhost:3001/auth/google/callback';
const CLIENT_ID = 'test.apps.googleusercontent.com';
const PASSWORD = 'GoogleTest123!';

describe('Google OAuth y sesión del frontend', () => {
  let app: INestApplication<App>;
  const settings = [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_CALLBACK_URL',
    'FRONTEND_ORIGIN',
    'COOKIE_SECURE',
    'COOKIE_SAME_SITE',
  ];
  const originalEnvironment = new Map(
    settings.map((key) => [key, process.env[key]]),
  );
  const config = new ConfigService();
  const jwt = new JwtService({ secret: 'google-oauth-test-secret' });
  const people = new Map<string, TestUser>();
  const sessions = new Map<string, TestSession>();
  const getToken =
    jest.fn<
      (options: {
        code: string;
        codeVerifier?: string;
      }) => Promise<{ tokens: { id_token?: string }; res: null }>
    >();
  const verifyIdToken =
    jest.fn<
      (options: { idToken: string; audience: string }) => Promise<LoginTicket>
    >();
  const createUser = jest.fn((data: Parameters<UsersService['create']>[0]) => {
    const user: TestUser = {
      id: randomUUID(),
      name: data.name,
      lastName: data.lastName ?? null,
      email: data.email.toLowerCase(),
      phoneCountryCode: data.phoneCountryCode ?? null,
      phone: data.phone ?? null,
      birthDate: data.birthDate ?? null,
      passwordHash: data.passwordHash ?? null,
      googleId: data.googleId ?? null,
      role: UserRole.ALUMNO,
    };
    people.set(user.id, user);
    return Promise.resolve({
      id: user.id,
      name: user.name,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
      phoneCountryCode: user.phoneCountryCode,
      phone: user.phone,
      birthDate: user.birthDate,
    });
  });
  const users = {
    findByGoogleId: (id: string) =>
      Promise.resolve(
        [...people.values()].find((user) => user.googleId === id),
      ),
    findByEmail: (email: string) =>
      Promise.resolve(
        [...people.values()].find((user) => user.email === email),
      ),
    findByEmailForLogin: (email: string) =>
      Promise.resolve(
        [...people.values()].find((user) => user.email === email),
      ),
    getById: (id: string) => Promise.resolve(people.get(id)),
    create: createUser,
  };
  const sessionRepository = {
    create: (data: Omit<TestSession, 'id'>) => ({ ...data, id: randomUUID() }),
    save: (session: TestSession) => {
      sessions.set(session.id, session);
      return Promise.resolve(session);
    },
    findOneBy: ({ id, userId }: { id: string; userId: string }) => {
      const session = sessions.get(id);
      return Promise.resolve(
        session?.userId === userId && session.revokedAt === null
          ? session
          : null,
      );
    },
    update: (
      { id, userId }: { id: string; userId: string },
      changes: { revokedAt: Date },
    ) => {
      const session = sessions.get(id);
      if (session?.userId === userId) Object.assign(session, changes);
      return Promise.resolve({ affected: session ? 1 : 0 });
    },
  };

  function cookies(response: request.Response): string[] {
    const value: unknown = response.headers['set-cookie'];
    return Array.isArray(value)
      ? value.filter((cookie): cookie is string => typeof cookie === 'string')
      : [];
  }

  function cookieValue(response: request.Response, name: string) {
    const value = cookies(response).find((cookie) =>
      cookie.startsWith(name + '='),
    );
    if (!value) throw new Error('Falta la cookie de prueba ' + name);
    return decodeURIComponent(value.split(';')[0].slice(name.length + 1));
  }

  function location(response: request.Response) {
    const value: unknown = response.headers.location;
    if (typeof value !== 'string') throw new Error('Falta la redirección');
    return new URL(value);
  }

  function ticket(nonce?: string, verified = true, sub = 'google-user') {
    const now = Math.floor(Date.now() / 1000);
    return new LoginTicket(undefined, {
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      sub,
      email: 'google@example.invalid',
      email_verified: verified,
      given_name: 'Ana',
      family_name: 'Prueba',
      iat: now,
      exp: now + 3600,
      nonce,
    });
  }

  async function start() {
    const agent = request.agent(app.getHttpServer());
    const response = await agent.get('/auth/google').expect(302);
    const url = location(response);
    return { agent, response, url, state: url.searchParams.get('state')! };
  }

  async function finish() {
    const attempt = await start();
    getToken.mockResolvedValueOnce({
      tokens: { id_token: 'google-id-token' },
      res: null,
    });
    verifyIdToken.mockResolvedValueOnce(
      ticket(attempt.url.searchParams.get('nonce')!),
    );
    const response = await attempt.agent
      .get('/auth/google/callback')
      .query({ code: 'google-code', state: attempt.state })
      .expect(302);
    return { ...attempt, response };
  }

  beforeAll(async () => {
    const fixture = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        AuthService,
        JwtAuthGuard,
        { provide: ConfigService, useValue: config },
        { provide: JwtService, useValue: jwt },
        { provide: UsersService, useValue: users },
        { provide: getRepositoryToken(Session), useValue: sessionRepository },
        {
          provide: OAuth2Client,
          useValue: {
            generateAuthUrl: (
              options: Parameters<OAuth2Client['generateAuthUrl']>[0],
            ) =>
              new OAuth2Client(
                CLIENT_ID,
                'test-client-secret',
                CALLBACK,
              ).generateAuthUrl(options),
            getToken,
            verifyIdToken,
          },
        },
      ],
    }).compile();
    app = fixture.createNestApplication<INestApplication<App>>();
    app.use(cookieParser());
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
    people.clear();
    sessions.clear();
    getToken.mockReset();
    verifyIdToken.mockReset();
    createUser.mockClear();
    config.set('GOOGLE_CLIENT_ID', CLIENT_ID);
    config.set('GOOGLE_CLIENT_SECRET', 'test-client-secret');
    config.set('GOOGLE_CALLBACK_URL', CALLBACK);
    config.set('FRONTEND_ORIGIN', FRONTEND);
    config.set('COOKIE_SECURE', undefined);
    config.set('COOKIE_SAME_SITE', undefined);
    delete process.env.COOKIE_SECURE;
    delete process.env.COOKIE_SAME_SITE;
  });

  afterAll(async () => {
    await app?.close();
    for (const [key, value] of originalEnvironment) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('redirige a Google con state, nonce y PKCE vinculados a una cookie HttpOnly', async () => {
    const attempt = await start();
    expect(attempt.url.origin).toBe('https://accounts.google.com');
    expect(attempt.url.searchParams.get('redirect_uri')).toBe(CALLBACK);
    expect(attempt.url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(attempt.url.searchParams.get('scope')).toBe('openid email profile');
    expect(attempt.url.searchParams.get('code_challenge_method')).toBe('S256');
    const transaction = await jwt.verifyAsync<{
      state: string;
      nonce: string;
      codeVerifier: string;
    }>(cookieValue(attempt.response, GOOGLE_OAUTH_COOKIE_NAME), {
      audience: 'google-oauth',
    });
    expect(transaction.state).toBe(attempt.state);
    expect(transaction.nonce).toBe(attempt.url.searchParams.get('nonce'));
    expect(attempt.url.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(transaction.codeVerifier).digest('base64url'),
    );
    expect(cookies(attempt.response)[0]).toContain('HttpOnly');
    expect(cookies(attempt.response)[0]).toContain('SameSite=Lax');
    expect(attempt.url.toString()).not.toContain('test-client-secret');
  });

  it('crea un student, establece la sesión y entrega el perfil esperado por el front', async () => {
    const attempt = await finish();
    expect(location(attempt.response).toString()).toBe(
      FRONTEND + '/auth/callback',
    );
    expect(
      cookies(attempt.response).find((cookie) =>
        cookie.startsWith(SESSION_COOKIE_NAME + '='),
      ),
    ).toContain('HttpOnly');
    expect(getToken).toHaveBeenCalledWith({
      code: 'google-code',
      codeVerifier: expect.any(String),
    });
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(sessions.size).toBe(1);
    const response = await attempt.agent.get('/auth/me').expect(200);
    const body = response.body as { user: { id: string } };
    expect(response.body).toEqual({
      user: {
        id: expect.any(String),
        role: 'student',
        firstName: 'Ana',
        lastName: 'Prueba',
        email: 'google@example.invalid',
        telefono: '',
        fechaNacimiento: '',
      },
    });
    expect(people.get(body.user.id)?.passwordHash).toBeNull();
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('reutiliza la cuenta Google y conserva su rol', async () => {
    const first = await finish();
    const user = [...people.values()][0];
    user.role = UserRole.ADMINISTRADOR;
    const second = await finish();
    const profile = await second.agent.get('/auth/me').expect(200);
    expect(profile.body).toMatchObject({
      user: { id: user.id, role: 'admin' },
    });
    expect(people.size).toBe(1);
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(cookieValue(first.response, SESSION_COOKIE_NAME)).not.toBe(
      cookieValue(second.response, SESSION_COOKIE_NAME),
    );
  });

  it('rechaza un state distinto sin consultar a Google ni crear sesión', async () => {
    const attempt = await start();
    const response = await attempt.agent
      .get('/auth/google/callback')
      .query({ code: 'code', state: 'otro-state' })
      .expect(302);
    expect(location(response).searchParams.get('error')).toBe(
      'google_auth_failed',
    );
    expect(getToken).not.toHaveBeenCalled();
    expect(sessions.size).toBe(0);
  });

  it('rechaza un callback sin cookie y una cookie alterada o vencida', async () => {
    const attempt = await start();
    const expired = await jwt.signAsync(
      {
        purpose: 'google-oauth',
        state: attempt.state,
        nonce: 'nonce',
        codeVerifier: 'verifier',
      },
      { expiresIn: -1, audience: 'google-oauth' },
    );
    for (const value of [undefined, 'cookie-alterada', expired]) {
      const callback = request(app.getHttpServer())
        .get('/auth/google/callback')
        .query({ code: 'code', state: attempt.state });
      if (value) callback.set('Cookie', GOOGLE_OAUTH_COOKIE_NAME + '=' + value);
      const response = await callback.expect(302);
      expect(location(response).searchParams.get('error')).toBe(
        'google_auth_failed',
      );
    }
    expect(getToken).not.toHaveBeenCalled();
  });

  it('devuelve access_denied cuando el usuario cancela en Google', async () => {
    const attempt = await start();
    const response = await attempt.agent
      .get('/auth/google/callback')
      .query({ error: 'access_denied', state: attempt.state })
      .expect(302);
    expect(location(response).toString()).toBe(
      FRONTEND + '/auth/callback?error=access_denied',
    );
    expect(getToken).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
  });

  it('rechaza un nonce que no corresponde al intento', async () => {
    const attempt = await start();
    getToken.mockResolvedValueOnce({
      tokens: { id_token: 'token' },
      res: null,
    });
    verifyIdToken.mockResolvedValueOnce(ticket('otro-nonce'));
    const response = await attempt.agent
      .get('/auth/google/callback')
      .query({ code: 'code', state: attempt.state })
      .expect(302);
    expect(location(response).searchParams.get('error')).toBe(
      'google_auth_failed',
    );
    expect(createUser).not.toHaveBeenCalled();
    expect(sessions.size).toBe(0);
  });

  it('no crea usuarios si Google falla o devuelve un correo no verificado', async () => {
    const failed = await start();
    getToken.mockRejectedValueOnce(new Error('detalle interno de Google'));
    const failure = await failed.agent
      .get('/auth/google/callback')
      .query({ code: 'code', state: failed.state })
      .expect(302);
    expect(location(failure).searchParams.get('error')).toBe(
      'google_auth_failed',
    );
    expect(location(failure).toString()).not.toContain('detalle');
    const unverified = await start();
    getToken.mockResolvedValueOnce({
      tokens: { id_token: 'token' },
      res: null,
    });
    verifyIdToken.mockResolvedValueOnce(
      ticket(unverified.url.searchParams.get('nonce')!, false),
    );
    const response = await unverified.agent
      .get('/auth/google/callback')
      .query({ code: 'code', state: unverified.state })
      .expect(302);
    expect(location(response).searchParams.get('error')).toBe(
      'google_auth_failed',
    );
    expect(people.size).toBe(0);
    expect(sessions.size).toBe(0);
  });

  it('no vincula automáticamente una cuenta local con el mismo correo', async () => {
    const user = await createUser({
      name: 'Cuenta local',
      email: 'google@example.invalid',
      passwordHash: 'hash-local',
    });
    const attempt = await finish();
    expect(location(attempt.response).searchParams.get('error')).toBe(
      'google_auth_failed',
    );
    expect(people.size).toBe(1);
    expect(people.get(user.id)?.googleId).toBeNull();
    expect(sessions.size).toBe(0);
  });

  it('exige sesión y respeta el vencimiento guardado en el servidor', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    const attempt = await finish();
    [...sessions.values()][0].expiresAt = new Date(Date.now() - 1000);
    await attempt.agent.get('/auth/me').expect(401);
  });

  it('cierra la sesión por cookie, elimina la cookie y rechaza reutilizar el JWT', async () => {
    const attempt = await finish();
    const token = cookieValue(attempt.response, SESSION_COOKIE_NAME);
    const response = await attempt.agent
      .post('/auth/logout')
      .set('Origin', FRONTEND)
      .expect(204);
    expect(
      cookies(response).some((cookie) =>
        cookie.startsWith(SESSION_COOKIE_NAME + '=;'),
      ),
    ).toBe(true);
    expect([...sessions.values()][0].revokedAt).toBeInstanceOf(Date);
    await attempt.agent.get('/auth/me').expect(401);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer ' + token)
      .expect(401);
  });

  it('rechaza cambios por cookie desde un origen ajeno o ausente', async () => {
    const attempt = await finish();
    await attempt.agent
      .post('/auth/logout')
      .set('Origin', 'https://otro.example')
      .expect(403);
    await attempt.agent.post('/auth/logout').expect(403);
    expect([...sessions.values()][0].revokedAt).toBeNull();
  });

  it('conserva POST /auth/google y las solicitudes con Bearer', async () => {
    verifyIdToken.mockResolvedValueOnce(ticket());
    const response = await request(app.getHttpServer())
      .post('/auth/google')
      .send({ idToken: 'token-post' })
      .expect(200);
    const { access_token } = response.body as { access_token: string };
    expect(typeof access_token).toBe('string');
    expect(getToken).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', 'Bearer ' + access_token)
      .expect(200);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', 'Bearer ' + access_token)
      .expect(204);
  });

  it('conserva el inicio de sesión con email y contraseña', async () => {
    const hash = await bcrypt.hash(PASSWORD, 4);
    await createUser({
      name: 'Cuenta local',
      email: 'local@example.invalid',
      passwordHash: hash,
    });
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'local@example.invalid', password: PASSWORD })
      .expect(200);
    const body = response.body as { access_token: string };
    expect(typeof body.access_token).toBe('string');
    expect(cookies(response)).toEqual([]);
  });

  describe('registro e inicio de sesión del frontend', () => {
    function registration(overrides: Record<string, unknown> = {}) {
      return {
        nombre: 'Ana',
        apellido: 'Prueba',
        email: 'ana@example.invalid',
        telefono: '+54 11 5555-1234',
        fechaNacimiento: '2000-05-20',
        password: PASSWORD,
        confirmPassword: PASSWORD,
        ...overrides,
      };
    }

    it.each([
      ['Argentina', '+54 11 5555-1234', '+54', '1155551234'],
      ['Colombia', '+57 300 123-4567', '+57', '3001234567'],
      ['Cuba', '+53 5 123-4567', '+53', '51234567'],
      ['Brasil', '+55 11 91234-5678', '+55', '11912345678'],
    ])(
      'acepta el registro del formulario para %s con confirmación',
      async (_, phone, prefix, national) => {
        const response = await request(app.getHttpServer())
          .post('/auth/register')
          .send(registration({ telefono: phone }))
          .expect(201);
        expect(response.body).toMatchObject({
          id: expect.any(String),
          name: 'Ana',
          lastName: 'Prueba',
          role: 'student',
          email: 'ana@example.invalid',
          phoneCountryCode: prefix,
          phone: national,
          birthDate: '2000-05-20',
        });
        const stored = [...people.values()][0];
        expect(stored.passwordHash).not.toBe(PASSWORD);
        expect(await bcrypt.compare(PASSWORD, stored.passwordHash!)).toBe(true);
        expect(response.body).not.toHaveProperty('passwordHash');
        expect(response.body).not.toHaveProperty('password');
        expect(response.body).not.toHaveProperty('confirmPassword');
        expect(stored).not.toHaveProperty('confirmPassword');
        expect(response.body).not.toHaveProperty('access_token');
        expect(sessions.size).toBe(0);
        expect(cookies(response)).toEqual([]);
      },
    );

    it('conserva el registro con los nombres de campos anteriores', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Ana',
          lastName: 'Prueba',
          email: 'ana@example.invalid',
          phoneCountryCode: '+54',
          phone: '11 5555-1234',
          birthDate: '2000-05-20',
          password: PASSWORD,
          confirmPassword: PASSWORD,
        })
        .expect(201);
      expect(response.body).toMatchObject({
        name: 'Ana',
        phone: '1155551234',
        role: 'student',
      });
    });

    it.each([undefined, null, '', 123])(
      'exige una confirmación de contraseña válida: %j',
      async (confirmPassword) => {
        await request(app.getHttpServer())
          .post('/auth/register')
          .send(registration({ confirmPassword }))
          .expect(400);
        expect(people.size).toBe(0);
        expect(sessions.size).toBe(0);
      },
    );

    it('rechaza una confirmación que no coincide con la contraseña', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/register')
        .send(registration({ confirmPassword: 'OtraClave123!' }))
        .expect(400);
      expect(response.body).toMatchObject({
        message: 'Las contraseñas no coinciden',
      });
      expect(people.size).toBe(0);
      expect(sessions.size).toBe(0);
    });

    it.each([
      { nombre: undefined },
      { nombre: '   ' },
      { nombre: null },
      { apellido: undefined },
      { telefono: '1155551234' },
      { telefono: '+54 123' },
      { telefono: '+1 2025550123' },
      { telefono: 541155551234 },
      { fechaNacimiento: '20/05/2000' },
      { fechaNacimiento: '2000-02-31' },
      { email: 'correo-invalido' },
      { password: 'corta' },
      { password: 'á'.repeat(37), confirmPassword: 'á'.repeat(37) },
      { role: 'admin' },
      { googleId: 'identidad-no-verificada' },
      { passwordHash: 'hash-enviado-por-el-cliente' },
      { name: 'Otro nombre' },
      { phoneCountryCode: '+57' },
      { phone: '1199999999' },
    ])('rechaza datos inválidos o contradictorios: %j', async (overrides) => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(registration(overrides))
        .expect(400);
      expect(people.size).toBe(0);
      expect(sessions.size).toBe(0);
    });

    it('rechaza un correo repetido aunque cambien las mayúsculas', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(registration())
        .expect(201);
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(registration({ email: ' ANA@EXAMPLE.INVALID ' }))
        .expect(409);
      expect(people.size).toBe(1);
      expect(sessions.size).toBe(0);
    });

    it('devuelve el usuario y token del front, y permite consultar y cerrar la sesión por cookie', async () => {
      const agent = request.agent(app.getHttpServer());
      await agent.post('/auth/register').send(registration()).expect(201);
      const response = await agent
        .post('/auth/login')
        .set('Origin', FRONTEND)
        .send({ email: ' ANA@EXAMPLE.INVALID ', password: PASSWORD })
        .expect(200);
      const body = response.body as {
        token: string;
        access_token: string;
        user: { id: string };
      };
      expect(typeof body.token).toBe('string');
      expect(body.access_token).toBe(body.token);
      expect(response.body).toMatchObject({
        user: {
          id: expect.any(String),
          role: 'student',
          firstName: 'Ana',
          lastName: 'Prueba',
          email: 'ana@example.invalid',
          telefono: '+54 1155551234',
          fechaNacimiento: '2000-05-20',
        },
      });
      expect(response.body).not.toHaveProperty('user.passwordHash');
      expect(response.body).not.toHaveProperty('user.googleId');
      expect(cookieValue(response, SESSION_COOKIE_NAME)).toBe(body.token);
      expect(
        cookies(response).find((cookie) =>
          cookie.startsWith(SESSION_COOKIE_NAME + '='),
        ),
      ).toContain('HttpOnly');
      expect(response.headers['cache-control']).toBe('no-store');
      const payload = await jwt.verifyAsync<{ sub: string; sid: string }>(
        body.token,
      );
      expect(payload.sub).toBe(body.user.id);
      expect(sessions.get(payload.sid)?.userId).toBe(body.user.id);
      const profile = await agent.get('/auth/me').expect(200);
      expect(profile.body).toEqual({
        user: (response.body as { user: unknown }).user,
      });
      await agent.post('/auth/logout').set('Origin', FRONTEND).expect(204);
      await agent.get('/auth/me').expect(401);
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Bearer ' + body.token)
        .expect(401);
    });

    it('conserva el rol del administrador al iniciar sesión', async () => {
      const user = await createUser({
        name: 'Admin',
        email: 'admin@example.invalid',
        passwordHash: await bcrypt.hash(PASSWORD, 4),
      });
      people.get(user.id)!.role = UserRole.ADMINISTRADOR;
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: user.email, password: PASSWORD })
        .expect(200);
      expect(response.body).toMatchObject({
        user: { id: user.id, firstName: 'Admin', role: 'admin' },
      });
    });

    it('no crea sesiones ni cookies ante credenciales incorrectas o cuentas Google sin contraseña', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(registration())
        .expect(201);
      for (const input of [
        { email: 'ana@example.invalid', password: 'Incorrecta123!' },
        { email: 'no-existe@example.invalid', password: PASSWORD },
      ]) {
        const response = await request(app.getHttpServer())
          .post('/auth/login')
          .set('Origin', FRONTEND)
          .send(input)
          .expect(401);
        expect(cookies(response)).toEqual([]);
      }
      await createUser({
        name: 'Google',
        email: 'google-only@example.invalid',
        googleId: 'google-only',
      });
      await request(app.getHttpServer())
        .post('/auth/login')
        .set('Origin', FRONTEND)
        .send({ email: 'google-only@example.invalid', password: PASSWORD })
        .expect(401);
      expect(sessions.size).toBe(0);
    });

    it('rechaza el inicio de sesión desde un origen ajeno antes de crear sesión', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send(registration())
        .expect(201);
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .set('Origin', 'https://otro.example')
        .send({ email: 'ana@example.invalid', password: PASSWORD })
        .expect(403);
      expect(cookies(response)).toEqual([]);
      expect(sessions.size).toBe(0);
    });
  });

  it('informa si falta configurar el secreto o el callback de Google', async () => {
    config.set('GOOGLE_CLIENT_SECRET', '');
    await request(app.getHttpServer()).get('/auth/google').expect(503);
    config.set('GOOGLE_CLIENT_SECRET', 'test-client-secret');
    config.set(
      'GOOGLE_CALLBACK_URL',
      'https://api.example.com/ruta-incorrecta',
    );
    await request(app.getHttpServer()).get('/auth/google').expect(503);
    expect(sessions.size).toBe(0);
  });

  it('usa cookies seguras para el backend HTTPS y frontend en otro sitio', () => {
    const deployed = new ConfigService({
      GOOGLE_CALLBACK_URL: 'https://api.example.com/auth/google/callback',
      FRONTEND_ORIGIN: 'https://front.example.net',
    });
    expect(sessionCookieOptions(deployed)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    expect(googleOAuthCookieOptions(deployed)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/auth/google/callback',
    });
    deployed.set('COOKIE_SECURE', 'false');
    expect(() => sessionCookieOptions(deployed)).toThrow();
  });
});
