import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles/roles.guard';
import { Session } from '../src/auth/session.entity';
import { DonationsController } from '../src/donations/donations.controller';
import { DonationsRepository } from '../src/donations/donations.repository';
import { DonationsService } from '../src/donations/donations.service';
import {
  Donation,
  DonationStatus,
} from '../src/donations/entities/donation.entity';
import { NotificationsEmailModule } from '../src/notifications-email/notifications-email.module';
import { NotificationsEmailService } from '../src/notifications-email/notifications-email.service';
import { UserRole } from '../src/users/user.entity';
import { UsersService } from '../src/users/users.service';

describe('Seguridad y permisos de donaciones (e2e sin servicios externos)', () => {
  const ownerId = randomUUID();
  const otherId = randomUUID();
  const adminId = randomUUID();
  const sessionIds: Record<string, string> = {
    [ownerId]: randomUUID(),
    [otherId]: randomUUID(),
    [adminId]: randomUUID(),
  };
  const users = [
    { id: ownerId, role: UserRole.ALUMNO },
    { id: otherId, role: UserRole.ALUMNO },
    { id: adminId, role: UserRole.ADMINISTRADOR },
  ];
  type TestSession = Pick<Session, 'id' | 'userId' | 'expiresAt' | 'revokedAt'>;
  const sessions = new Map<string, TestSession>();
  const donations = [
    Object.assign(new Donation(), {
      id: randomUUID(),
      stripeSessionId: 'cs_test_owner',
      userId: ownerId,
      amount: 25,
      currency: 'usd',
      status: DonationStatus.PENDING,
      donorEmail: 'owner@example.invalid',
    }),
    Object.assign(new Donation(), {
      id: randomUUID(),
      stripeSessionId: 'cs_test_other',
      userId: otherId,
      amount: 5,
      currency: 'usd',
      status: DonationStatus.PENDING,
    }),
    Object.assign(new Donation(), {
      id: randomUUID(),
      stripeSessionId: 'cs_test_unassigned',
      userId: null,
      amount: 5,
      currency: 'usd',
      status: DonationStatus.PENDING,
    }),
  ];
  const sendMail = jest.fn();
  const jwtService = new JwtService({
    secret: 'permissions-e2e-test-secret',
    signOptions: { algorithm: 'HS256', expiresIn: '1h' },
    verifyOptions: { algorithms: ['HS256'] },
  });
  let app: INestApplication<App> | undefined;

  function server() {
    if (!app) throw new Error('Falta inicializar la aplicación de prueba.');
    return app.getHttpServer();
  }

  function token(userId: string) {
    return jwtService.sign({ sub: userId, sid: sessionIds[userId] });
  }

  beforeAll(async () => {
    const fixture = await Test.createTestingModule({
      imports: [NotificationsEmailModule],
      controllers: [DonationsController],
      providers: [
        DonationsService,
        DonationsRepository,
        JwtAuthGuard,
        RolesGuard,
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: new ConfigService() },
        {
          provide: UsersService,
          useValue: {
            findById: (id: string) =>
              Promise.resolve(users.find((user) => user.id === id) ?? null),
          },
        },
        {
          provide: getRepositoryToken(Session),
          useValue: {
            findOneBy: ({ id, userId }: Pick<Session, 'id' | 'userId'>) => {
              const session = sessions.get(id);
              return Promise.resolve(
                session?.userId === userId && session.revokedAt === null
                  ? session
                  : null,
              );
            },
          },
        },
        {
          provide: getRepositoryToken(Donation),
          useValue: {
            findOne: ({ where }: { where: Partial<Donation> }) =>
              Promise.resolve(
                donations.find((donation) =>
                  Object.entries(where).every(
                    ([key, value]) => donation[key as keyof Donation] === value,
                  ),
                ) ?? null,
              ),
          },
        },
      ],
    })
      .overrideProvider(NotificationsEmailService)
      .useValue({
        sendLoginAlert: sendMail,
        sendUserRegister: sendMail,
        sendDonationReceipt: sendMail,
        sendEnrollmentConfirmation: sendMail,
        sendAssessmentApproved: sendMail,
        sendCourseApproved: sendMail,
      })
      .compile();
    app = fixture.createNestApplication<INestApplication<App>>();
    await app.init();
  });

  beforeEach(() => {
    sessions.clear();
    for (const user of users) {
      sessions.set(sessionIds[user.id], {
        id: sessionIds[user.id],
        userId: user.id,
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
      });
    }
    sendMail.mockClear();
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('permite consultar la donación propia con una sesión válida', async () => {
    const response = await request(server())
      .get('/donations/session/cs_test_owner')
      .set('Authorization', 'Bearer ' + token(ownerId))
      .expect(200);

    expect(response.body).toMatchObject({
      id: donations[0].id,
      userId: ownerId,
      stripeSessionId: 'cs_test_owner',
    });
  });

  it('rechaza la consulta sin token', async () => {
    await request(server()).get('/donations/session/cs_test_owner').expect(401);
  });

  it('rechaza un token falsificado', async () => {
    await request(server())
      .get('/donations/session/cs_test_owner')
      .set('Authorization', 'Bearer token-falsificado')
      .expect(401);
  });

  it('rechaza un JWT vencido aunque la sesión siga activa', async () => {
    const expired = jwtService.sign(
      { sub: ownerId, sid: sessionIds[ownerId] },
      { expiresIn: -1 },
    );
    await request(server())
      .get('/donations/session/cs_test_owner')
      .set('Authorization', 'Bearer ' + expired)
      .expect(401);
  });

  it.each(['revocada', 'vencida'])(
    'rechaza una sesión %s aunque el JWT siga vigente',
    async (state) => {
      const session = sessions.get(sessionIds[ownerId])!;
      if (state === 'revocada') session.revokedAt = new Date();
      else session.expiresAt = new Date(Date.now() - 1000);

      await request(server())
        .get('/donations/session/cs_test_owner')
        .set('Authorization', 'Bearer ' + token(ownerId))
        .expect(401);
    },
  );

  it.each([
    { label: 'otro alumno', userId: otherId, sessionId: 'cs_test_owner' },
    {
      label: 'el dueño de otra donación',
      userId: ownerId,
      sessionId: 'cs_test_other',
    },
    {
      label: 'un administrador en la ruta personal',
      userId: adminId,
      sessionId: 'cs_test_owner',
    },
  ])('oculta una donación ajena a $label', async ({ userId, sessionId }) => {
    await request(server())
      .get('/donations/session/' + sessionId)
      .set('Authorization', 'Bearer ' + token(userId))
      .expect(404);
  });

  it('no permite elegir el dueño mediante parámetros de consulta', async () => {
    await request(server())
      .get('/donations/session/cs_test_owner')
      .query({ userId: ownerId })
      .set('Authorization', 'Bearer ' + token(otherId))
      .expect(404);
  });

  it.each(['cs_test_missing', 'cs_test_unassigned'])(
    'no devuelve una sesión inexistente o sin dueño: %s',
    async (sessionId) => {
      await request(server())
        .get('/donations/session/' + sessionId)
        .set('Authorization', 'Bearer ' + token(ownerId))
        .expect(404);
    },
  );

  it('mantiene la consulta administrativa de otras donaciones', async () => {
    await request(server())
      .get('/donations/' + donations[0].id)
      .set('Authorization', 'Bearer ' + token(adminId))
      .expect(200);
    await request(server())
      .get('/donations/' + donations[0].id)
      .set('Authorization', 'Bearer ' + token(otherId))
      .expect(403);
  });

  it.each([
    'login-alert',
    'register',
    'donation-receipt',
    'enrollment-confirmation',
    'assessment-approved',
    'course-approved',
  ])('no expone el envío manual de correo: %s', async (route) => {
    await request(server())
      .post('/notifications-email/' + route)
      .send({ email: 'recipient@example.invalid' })
      .expect(404);
    await request(server())
      .post('/notifications-email/' + route)
      .set('Authorization', 'Bearer ' + token(adminId))
      .send({ email: 'recipient@example.invalid' })
      .expect(404);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
