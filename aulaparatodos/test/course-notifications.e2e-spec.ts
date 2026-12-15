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
import { ConfigService } from '@nestjs/config';
import { config } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { QueryRunner } from 'typeorm';
import { typeOrmConfig } from '../src/config/typeorm.config';
import { CourseNotificationsRepository } from '../src/notifications-email/course-updates/course-notifications.repository';
import { CourseNotificationCheckpoint } from '../src/notifications-email/course-updates/entities/course-notification-checkpoint.entity';
import { CourseNotificationDelivery } from '../src/notifications-email/course-updates/entities/course-notification-delivery.entity';

// Solo tablas TEMPORARY de esta conexión: nunca escribe en tablas de la aplicación.
const databaseTests =
  process.env.COURSE_NOTIFICATIONS_TEST_DB === 'true'
    ? describe
    : describe.skip;
jest.setTimeout(60_000);

databaseTests(
  'Novedades: consultas y transacciones PostgreSQL aisladas',
  () => {
    let dataSource: DataSource;
    let runner: QueryRunner;
    let repository: CourseNotificationsRepository;
    const ids = {
      course: randomUUID(),
      newCourse: randomUUID(),
      module: randomUUID(),
      student: randomUUID(),
      other: randomUUID(),
      admin: randomUUID(),
      enrollment: randomUUID(),
      evaluation: randomUUID(),
    };
    const now = new Date('2026-12-14T12:00:00Z');

    beforeAll(async () => {
      config({ path: ['.env.development.local', '.env'], quiet: true });
      const options = typeOrmConfig(new ConfigService());
      if (options.type !== 'postgres')
        throw new Error('Las pruebas requieren PostgreSQL');
      dataSource = new DataSource({
        ...options,
        type: 'postgres',
        logging: false,
        synchronize: false,
        installExtensions: false,
        entities: [CourseNotificationCheckpoint, CourseNotificationDelivery],
      });
      await dataSource.initialize();
      runner = dataSource.createQueryRunner();
      await runner.connect();
      await runner.query('SET search_path TO pg_temp');
      await runner.query(`
      CREATE TEMP TABLE courses (id uuid PRIMARY KEY, titulo varchar(150), activo boolean);
      CREATE TEMP TABLE course_modules (id uuid PRIMARY KEY, "cursoId" uuid, titulo varchar(150));
      CREATE TEMP TABLE lessons (id uuid PRIMARY KEY, "moduloId" uuid, titulo varchar(150), "esPremium" boolean DEFAULT false);
      CREATE TEMP TABLE evaluations (id uuid PRIMARY KEY, "moduloId" uuid, titulo varchar(150), activo boolean, "fechaInicio" timestamptz, "fechaFin" timestamptz);
      CREATE TEMP TABLE users (id uuid PRIMARY KEY, name varchar(100), email varchar(254), role varchar(15));
      CREATE TEMP TABLE course_enrollments (id uuid PRIMARY KEY, "userId" uuid, "courseId" uuid, status varchar(15));
      CREATE TEMP TABLE module_accesses ("userId" uuid, "moduleId" uuid, "enrollmentId" uuid, status varchar(15));
      CREATE TEMP TABLE donations (id uuid PRIMARY KEY, "userId" uuid, status varchar(15), "donatedAt" timestamp, "createdAt" timestamp DEFAULT now());
      CREATE TEMP TABLE evaluation_attempts (id uuid PRIMARY KEY, "inscripcionId" uuid, "evaluacionId" uuid, "numeroIntento" int, estado varchar(15), calificacion numeric, "puntajeObtenido" numeric, "puntajeMaximo" numeric, aprobado boolean);
      CREATE TEMP TABLE course_notification_checkpoints (id varchar(40) PRIMARY KEY, data jsonb, "updatedAt" timestamptz DEFAULT now());
      CREATE TEMP TABLE course_notification_deliveries (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "eventKey" varchar(180), "userId" uuid,
        kind varchar(30), data jsonb, status varchar(15) DEFAULT 'pending', attempts int DEFAULT 0,
        "nextAttemptAt" timestamptz, "createdAt" timestamptz DEFAULT now(), "sentAt" timestamptz,
        "messageId" varchar(255), UNIQUE("eventKey", "userId")
      );
    `);
      repository = new CourseNotificationsRepository(dataSource);
    });

    afterAll(async () => {
      if (runner && !runner.isReleased) await runner.release();
      if (dataSource?.isInitialized) await dataSource.destroy();
    });

    beforeEach(async () => {
      await runner.query(
        'TRUNCATE pg_temp.courses, pg_temp.course_modules, pg_temp.lessons, pg_temp.evaluations, pg_temp.users, pg_temp.course_enrollments, pg_temp.module_accesses, pg_temp.donations, pg_temp.evaluation_attempts, pg_temp.course_notification_checkpoints, pg_temp.course_notification_deliveries',
      );
      await runner.query('INSERT INTO pg_temp.courses VALUES ($1, $2, true)', [
        ids.course,
        'Informática',
      ]);
      await runner.query(
        'INSERT INTO pg_temp.course_modules VALUES ($1, $2, $3)',
        [ids.module, ids.course, 'Módulo inicial'],
      );
      await runner.query(
        'INSERT INTO pg_temp.lessons (id, "moduloId", titulo) VALUES ($1, $2, $3)',
        [randomUUID(), ids.module, 'Clase histórica'],
      );
      await runner.query(
        'INSERT INTO pg_temp.evaluations VALUES ($1, $2, $3, true, $4, $5)',
        [
          ids.evaluation,
          ids.module,
          'Evaluación',
          new Date(now.getTime() + 60_000),
          new Date(now.getTime() + 600_000),
        ],
      );
      for (const [id, role] of [
        [ids.student, 'student'],
        [ids.other, 'student'],
        [ids.admin, 'admin'],
      ]) {
        await runner.query(
          'INSERT INTO pg_temp.users VALUES ($1, $2, $3, $4)',
          [id, 'Alumno', `${id}@example.invalid`, role],
        );
      }
      await runner.query(
        'INSERT INTO pg_temp.course_enrollments VALUES ($1, $2, $3, $4)',
        [ids.enrollment, ids.student, ids.course, 'approved'],
      );
      await runner.query(
        'INSERT INTO pg_temp.module_accesses VALUES ($1, $2, $3, $4)',
        [ids.student, ids.module, ids.enrollment, 'approved'],
      );
      expect(await repository.collectChanges(runner, now)).toBe(0);
    });

    it('registra los destinatarios correctos, agrupa clases y no duplica avisos al repetir la revisión', async () => {
      await runner.query('INSERT INTO pg_temp.courses VALUES ($1, $2, true)', [
        ids.newCourse,
        'Curso nuevo',
      ]);
      await runner.query(
        'INSERT INTO pg_temp.lessons (id, "moduloId", titulo) VALUES ($1, $2, $3), ($4, $2, $5)',
        [randomUUID(), ids.module, 'Primera', randomUUID(), 'Segunda'],
      );
      await runner.query('UPDATE pg_temp.evaluations SET "fechaInicio" = $1', [
        now,
      ]);
      expect(await repository.collectChanges(runner, now)).toBe(4);
      expect(await repository.collectChanges(runner, now)).toBe(0);
      const pending = await repository.findPending(runner.manager, now, 50);
      expect(pending).toHaveLength(4);
      expect(
        pending
          .filter((delivery) => delivery.kind === 'course_published')
          .map((delivery) => delivery.userId)
          .sort(),
      ).toEqual([ids.student, ids.other].sort());
      expect(
        pending.find((delivery) => delivery.kind === 'lessons_added')?.data
          .lessons,
      ).toHaveLength(2);
      for (const delivery of pending) {
        expect(
          await repository.findRecipient(runner.manager, delivery, now),
        ).not.toBeNull();
      }
      const closedAt = new Date(now.getTime() + 600_000);
      expect(await repository.collectChanges(runner, closedAt)).toBe(1);
      const all = await repository.findPending(runner.manager, closedAt, 50);
      const closed = all.find(
        (delivery) => delivery.kind === 'evaluation_closed',
      )!;
      const opened = all.find(
        (delivery) => delivery.kind === 'evaluation_opened',
      )!;
      expect(
        await repository.findRecipient(runner.manager, closed, closedAt),
      ).not.toBeNull();
      expect(
        await repository.findRecipient(runner.manager, opened, closedAt),
      ).toBeNull();
    });

    it('vuelve a verificar permisos y cancela contenido eliminado antes del envío', async () => {
      await runner.query(
        'INSERT INTO pg_temp.lessons (id, "moduloId", titulo) VALUES ($1, $2, $3)',
        [randomUUID(), ids.module, 'Nueva clase'],
      );
      await runner.query('UPDATE pg_temp.evaluations SET "fechaInicio" = $1', [
        now,
      ]);
      await repository.collectChanges(runner, now);
      const pending = await repository.findPending(runner.manager, now, 50);
      const evaluation = pending.find(
        (delivery) => delivery.kind === 'evaluation_opened',
      )!;
      const lessons = pending.find(
        (delivery) => delivery.kind === 'lessons_added',
      )!;
      await runner.query(
        "UPDATE pg_temp.module_accesses SET status = 'pending'",
      );
      expect(
        await repository.findRecipient(runner.manager, evaluation, now),
      ).toBeNull();
      expect(
        await repository.findRecipient(runner.manager, lessons, now),
      ).not.toBeNull();
      await runner.query('DELETE FROM pg_temp.lessons WHERE id = $1', [
        lessons.data.lessons![0].id,
      ]);
      expect(
        await repository.findRecipient(runner.manager, lessons, now),
      ).toBeNull();
      await runner.query(
        "UPDATE pg_temp.course_enrollments SET status = 'canceled'",
      );
      expect(
        await repository.findRecipient(runner.manager, evaluation, now),
      ).toBeNull();
    });

    it('solo anuncia Premium con pagos confirmados y alcanza a donantes que no están inscriptos', async () => {
      const donationId = randomUUID();
      await runner.query(
        'INSERT INTO pg_temp.donations (id, "userId", status) VALUES ($1, $2, $3)',
        [donationId, ids.other, 'pending'],
      );
      expect(await repository.collectChanges(runner, now)).toBe(0);
      await runner.query(
        "UPDATE pg_temp.donations SET status = 'succeeded' WHERE id = $1",
        [donationId],
      );
      const lessonId = randomUUID();
      await runner.query(
        'INSERT INTO pg_temp.lessons (id, "moduloId", titulo, "esPremium") VALUES ($1, $2, $3, true)',
        [lessonId, ids.module, 'Nueva clase Premium'],
      );
      expect(await repository.collectChanges(runner, now)).toBe(2);
      const pending = await repository.findPending(runner.manager, now, 50);
      expect(pending.map((delivery) => delivery.userId)).toEqual([
        ids.other,
        ids.other,
      ]);
      expect(pending.map((delivery) => delivery.kind).sort()).toEqual([
        'premium_content',
        'premium_unlocked',
      ]);
      for (const delivery of pending)
        expect(
          await repository.findRecipient(runner.manager, delivery, now),
        ).not.toBeNull();
      await runner.query(
        "UPDATE pg_temp.donations SET status = 'refunded' WHERE id = $1",
        [donationId],
      );
      for (const delivery of pending)
        expect(
          await repository.findRecipient(runner.manager, delivery, now),
        ).toBeNull();
    });

    it('programa ambos recordatorios y descarta avisos atrasados o de una fecha anterior', async () => {
      const startsAt = new Date(now.getTime() + 60 * 60_000);
      await runner.query(
        'UPDATE pg_temp.evaluations SET "fechaInicio" = $1, "fechaFin" = $2',
        [startsAt, new Date(startsAt.getTime() + 60 * 60_000)],
      );
      expect(await repository.collectChanges(runner, now)).toBe(2);
      const pending = await repository.findPending(
        runner.manager,
        now,
        50,
        true,
      );
      expect(pending).toHaveLength(1);
      expect(pending[0].data.reminderMinutes).toBe(60);
      expect(
        await repository.findRecipient(runner.manager, pending[0], now),
      ).not.toBeNull();
      expect(
        await repository.findRecipient(
          runner.manager,
          pending[0],
          new Date(now.getTime() + 5 * 60_000),
        ),
      ).toBeNull();
      const halfway = new Date(now.getTime() + 30 * 60_000);
      const later = await repository.findPending(
        runner.manager,
        halfway,
        50,
        true,
      );
      const reminder30 = later.find(
        (delivery) => delivery.data.reminderMinutes === 30,
      )!;
      expect(
        await repository.findRecipient(runner.manager, reminder30, halfway),
      ).not.toBeNull();
      await runner.query('UPDATE pg_temp.evaluations SET "fechaInicio" = $1', [
        new Date(startsAt.getTime() + 60 * 60_000),
      ]);
      expect(
        await repository.findRecipient(runner.manager, reminder30, halfway),
      ).toBeNull();
    });

    it('solo entrega el resultado al dueño y consulta la nota definitiva incluso con acceso revocado', async () => {
      const attemptId = randomUUID();
      await runner.query(
        `INSERT INTO pg_temp.evaluation_attempts VALUES ($1, $2, $3, 1, 'completed', 86.5, 8.65, 10, true)`,
        [attemptId, ids.enrollment, ids.evaluation],
      );
      expect(await repository.collectChanges(runner, now)).toBe(1);
      const [delivery] = await repository.findPending(runner.manager, now, 50);
      expect(delivery).toMatchObject({
        kind: 'evaluation_result',
        userId: ids.student,
        data: { grade: 86.5, passed: true },
      });
      await runner.query(
        "UPDATE pg_temp.course_enrollments SET status = 'canceled'",
      );
      await runner.query('UPDATE pg_temp.courses SET activo = false');
      expect(
        await repository.findRecipient(runner.manager, delivery, now),
      ).not.toBeNull();
      expect(
        await repository.findRecipient(
          runner.manager,
          { ...delivery, userId: ids.other },
          now,
        ),
      ).toBeNull();
      await runner.query(
        'UPDATE pg_temp.evaluation_attempts SET calificacion = 0, "puntajeObtenido" = 0, aprobado = false',
      );
      expect(
        await repository.findRecipient(runner.manager, delivery, now),
      ).not.toBeNull();
      expect(delivery.data).toMatchObject({ grade: 0, passed: false });
    });

    it('repite la invitación cada dos minutos sin duplicarla dentro de la misma ventana ni acumular atrasos', async () => {
      expect(await repository.queueDonationInvitations(runner, now)).toBe(2);
      const first = await repository.findPending(runner.manager, now, 50, true);
      expect(first).toHaveLength(2);
      expect(first.map((delivery) => delivery.userId).sort()).toEqual(
        [ids.student, ids.other].sort(),
      );
      expect(
        first.every((delivery) => delivery.kind === 'donation_invitation'),
      ).toBe(true);
      expect(
        await repository.queueDonationInvitations(
          runner,
          new Date(now.getTime() + 30_000),
        ),
      ).toBe(0);
      const next = new Date(now.getTime() + 120_000);
      expect(await repository.queueDonationInvitations(runner, next)).toBe(2);
      const pending = await repository.findPending(
        runner.manager,
        next,
        50,
        true,
      );
      expect(pending).toHaveLength(2);
      expect(pending[0].eventKey).not.toBe(first[0].eventKey);
      expect(
        await repository.findRecipient(runner.manager, first[0], next),
      ).toBeNull();
      const old = (await runner.query(
        'SELECT status FROM pg_temp.course_notification_deliveries WHERE id = $1',
        [first[0].id],
      )) as Array<{ status: string }>;
      expect(old[0].status).toBe('canceled');
    });

    it('excluye donantes confirmados y vuelve a comprobar el pago antes de invitar', async () => {
      await runner.query(
        'INSERT INTO pg_temp.donations (id, "userId", status) VALUES ($1, $2, $3)',
        [randomUUID(), ids.other, 'succeeded'],
      );
      expect(await repository.queueDonationInvitations(runner, now)).toBe(1);
      const [delivery] = await repository.findPending(
        runner.manager,
        now,
        50,
        true,
      );
      expect(delivery.userId).toBe(ids.student);
      expect(
        await repository.findRecipient(runner.manager, delivery, now),
      ).not.toBeNull();
      await runner.query(
        'INSERT INTO pg_temp.donations (id, "userId", status) VALUES ($1, $2, $3)',
        [randomUUID(), ids.student, 'pending'],
      );
      expect(
        await repository.findRecipient(runner.manager, delivery, now),
      ).not.toBeNull();
      await runner.query(
        'UPDATE pg_temp.donations SET status = \'succeeded\' WHERE "userId" = $1',
        [ids.student],
      );
      expect(
        await repository.findRecipient(runner.manager, delivery, now),
      ).toBeNull();
    });

    it('revierte los avisos y el punto de control juntos si falla una escritura', async () => {
      await runner.query('INSERT INTO pg_temp.courses VALUES ($1, $2, true)', [
        ids.newCourse,
        'Curso nuevo',
      ]);
      await runner.query(
        'INSERT INTO pg_temp.lessons (id, "moduloId", titulo) VALUES ($1, $2, $3)',
        [randomUUID(), ids.module, 'Nueva clase'],
      );
      await runner.query(
        "ALTER TABLE pg_temp.course_notification_deliveries ADD CONSTRAINT reject_lessons CHECK (kind <> 'lessons_added')",
      );
      try {
        await expect(repository.collectChanges(runner, now)).rejects.toThrow();
        expect(await repository.findPending(runner.manager, now, 50)).toEqual(
          [],
        );
      } finally {
        await runner.query(
          'ALTER TABLE pg_temp.course_notification_deliveries DROP CONSTRAINT reject_lessons',
        );
      }
      expect(await repository.collectChanges(runner, now)).toBe(3);
      expect(await repository.collectChanges(runner, now)).toBe(0);
    });
  },
);
