import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { EntityManager, QueryRunner } from 'typeorm';
import { CourseNotificationCheckpoint } from './entities/course-notification-checkpoint.entity';
import { CourseNotificationDelivery } from './entities/course-notification-delivery.entity';
import {
  evaluationNoticeState,
  planCourseNotifications,
} from './course-notifications.planner';
import type { NotificationSnapshot } from './course-notifications.types';

const CHECKPOINT_ID = 'course-updates-v1';

@Injectable()
export class CourseNotificationsRepository {
  constructor(private readonly dataSource: DataSource) {}

  async runExclusive<T>(
    task: (runner: QueryRunner) => Promise<T>,
    requireTables = true,
  ): Promise<T | null> {
    const runner = this.dataSource.createQueryRunner();
    let locked = false;
    try {
      await runner.connect();
      const result = (await runner.query(
        'SELECT pg_try_advisory_lock($1, $2) AS locked',
        [763421, 1],
      )) as Array<{ locked: boolean }>;
      locked = result[0]?.locked === true;
      if (!locked) return null;
      if (
        requireTables &&
        (!(await runner.hasTable('course_notification_checkpoints')) ||
          !(await runner.hasTable('course_notification_deliveries')))
      ) {
        throw new Error(
          'Faltan las tablas de notificaciones. Ejecutá npm run notifications:setup.',
        );
      }
      return await task(runner);
    } finally {
      try {
        if (locked) {
          await runner.query('SELECT pg_advisory_unlock($1, $2)', [763421, 1]);
        }
      } finally {
        await runner.release();
      }
    }
  }

  async collectChanges(runner: QueryRunner, now: Date): Promise<number> {
    await runner.startTransaction('REPEATABLE READ');
    try {
      const manager = runner.manager;
      const repository = manager.getRepository(CourseNotificationCheckpoint);
      const previous = await repository.findOneBy({ id: CHECKPOINT_ID });
      const snapshot = await this.loadSnapshot(manager);
      const { checkpoint, notifications } = planCourseNotifications(
        snapshot,
        previous?.data ?? null,
        now,
      );
      let queued = 0;
      for (const notification of notifications) {
        const deliveries = notification.userIds.map((userId) => ({
          userId,
          eventKey: notification.eventKey,
          kind: notification.kind,
          data: notification.data,
          nextAttemptAt: notification.readyAt ?? now,
        }));
        for (let offset = 0; offset < deliveries.length; offset += 100) {
          const batch = deliveries.slice(offset, offset + 100);
          await manager
            .createQueryBuilder()
            .insert()
            .into(CourseNotificationDelivery)
            .values(batch)
            .orIgnore()
            .execute();
          queued += batch.length;
        }
      }
      await repository.save(
        repository.create({ id: CHECKPOINT_ID, data: checkpoint }),
      );
      await runner.commitTransaction();
      return queued;
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    }
  }

  async queueDonationInvitations(
    runner: QueryRunner,
    now: Date,
  ): Promise<number> {
    await runner.startTransaction();
    try {
      const manager = runner.manager;
      const eventKey = this.donationInvitationKey(now);
      // No acumular campañas atrasadas mientras el proveedor no está disponible.
      await manager
        .getRepository(CourseNotificationDelivery)
        .createQueryBuilder()
        .update()
        .set({ status: 'canceled' })
        .where(
          'kind = :kind AND status = :status AND "eventKey" <> :eventKey',
          {
            kind: 'donation_invitation',
            status: 'pending',
            eventKey,
          },
        )
        .execute();
      const students = await manager.query<Array<{ id: string }>>(
        `SELECT u.id FROM users u WHERE u.role = 'student'
         AND NOT EXISTS (SELECT 1 FROM donations d WHERE d."userId" = u.id AND d.status = 'succeeded')`,
      );
      let queued = 0;
      for (let offset = 0; offset < students.length; offset += 100) {
        const result = await manager
          .createQueryBuilder()
          .insert()
          .into(CourseNotificationDelivery)
          .values(
            students.slice(offset, offset + 100).map((student) => ({
              userId: student.id,
              eventKey,
              kind: 'donation_invitation' as const,
              data: { courseId: null, courseTitle: 'Aula Para Todos' },
              nextAttemptAt: now,
            })),
          )
          .orIgnore()
          .returning('id')
          .execute();
        queued += (result.raw as Array<{ id: string }>).length;
      }
      await runner.commitTransaction();
      return queued;
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    }
  }

  findPending(
    manager: EntityManager,
    now: Date,
    limit: number,
    remindersOnly = false,
  ): Promise<CourseNotificationDelivery[]> {
    const query = manager
      .getRepository(CourseNotificationDelivery)
      .createQueryBuilder('delivery')
      .where('delivery.status = :status', { status: 'pending' })
      .andWhere('delivery.nextAttemptAt <= :now', { now });
    if (remindersOnly)
      query.andWhere('delivery.kind IN (:...kinds)', {
        kinds: ['evaluation_reminder', 'donation_invitation'],
      });
    return query
      .orderBy(
        "CASE WHEN delivery.kind = 'evaluation_reminder' THEN 0 WHEN delivery.kind = 'donation_invitation' THEN 2 ELSE 1 END",
        'ASC',
      )
      .addOrderBy('delivery.nextAttemptAt', 'ASC')
      .addOrderBy('delivery.id', 'ASC')
      .take(limit)
      .getMany();
  }

  async findRecipient(
    manager: EntityManager,
    delivery: CourseNotificationDelivery,
    now: Date,
  ): Promise<{ email: string; name: string } | null> {
    const { courseId, moduleId, evaluationId } = delivery.data;
    if (delivery.kind === 'donation_invitation') {
      if (delivery.eventKey !== this.donationInvitationKey(now)) return null;
      const students = await manager.query<
        Array<{ email: string; name: string }>
      >(
        `SELECT u.email, u.name FROM users u WHERE u.id = $1 AND u.role = 'student'
         AND NOT EXISTS (SELECT 1 FROM donations d WHERE d."userId" = u.id AND d.status = 'succeeded')`,
        [delivery.userId],
      );
      return students[0] ?? null;
    }
    if (delivery.kind === 'premium_unlocked') {
      const donors = await manager.query<
        Array<{ email: string; name: string }>
      >(
        `SELECT u.email, u.name FROM users u WHERE u.id = $1 AND u.role = 'student'
         AND EXISTS (SELECT 1 FROM donations d WHERE d."userId" = u.id AND d.status = 'succeeded')`,
        [delivery.userId],
      );
      return donors[0] ?? null;
    }
    if (delivery.kind === 'evaluation_result') {
      const results = await manager.query<
        Array<{
          email: string;
          name: string;
          title: string;
          evaluationTitle: string;
          grade: number;
          score: number;
          maxScore: number;
          passed: boolean;
          attemptNumber: number;
        }>
      >(
        `SELECT u.email, u.name, c.titulo AS title, e.titulo AS "evaluationTitle",
         a.calificacion::float8 AS grade, a."puntajeObtenido"::float8 AS score,
         a."puntajeMaximo"::float8 AS "maxScore", a.aprobado AS passed, a."numeroIntento" AS "attemptNumber"
         FROM evaluation_attempts a JOIN course_enrollments ce ON ce.id = a."inscripcionId"
         JOIN users u ON u.id = ce."userId" JOIN evaluations e ON e.id = a."evaluacionId"
         JOIN course_modules m ON m.id = e."moduloId" JOIN courses c ON c.id = m."cursoId" AND c.id = ce."courseId"
         WHERE a.id = $1 AND u.id = $2 AND c.id = $3 AND e.id = $4 AND u.role = 'student'
         AND a.estado IN ('completed', 'expired') AND a.calificacion IS NOT NULL
         AND a."puntajeObtenido" IS NOT NULL AND a.aprobado IS NOT NULL`,
        [delivery.data.attemptId, delivery.userId, courseId, evaluationId],
      );
      const result = results[0];
      if (!result) return null;
      delivery.data = {
        ...delivery.data,
        courseTitle: result.title,
        evaluationTitle: result.evaluationTitle,
        grade: result.grade,
        score: result.score,
        maxScore: result.maxScore,
        passed: result.passed,
        attemptNumber: result.attemptNumber,
      };
      return { email: result.email, name: result.name };
    }
    const rows = await manager.query<
      Array<{ email: string; name: string; hasPremium: boolean }>
    >(
      `SELECT u.email, u.name, EXISTS (SELECT 1 FROM donations d WHERE d."userId" = u.id AND d.status = 'succeeded') AS "hasPremium" FROM users u
       JOIN courses c ON c.id = $2 AND c.activo = true
       WHERE u.id = $1 AND u.role = 'student'
       AND ($3 = 'course_published' OR ($3 = 'premium_content' AND EXISTS (
         SELECT 1 FROM donations d WHERE d."userId" = u.id AND d.status = 'succeeded'
       )) OR ($3 <> 'premium_content' AND EXISTS (
         SELECT 1 FROM course_enrollments ce
         WHERE ce."userId" = u.id AND ce."courseId" = c.id AND ce.status = 'approved'
         AND ($3 = 'lessons_added' OR EXISTS (
           SELECT 1 FROM module_accesses ma
           WHERE ma."enrollmentId" = ce.id AND ma."userId" = u.id
           AND ma."moduleId" = $4 AND ma.status = 'approved'
         ))
       )))`,
      [delivery.userId, courseId, delivery.kind, moduleId ?? null],
    );
    if (!rows[0]) return null;
    if (
      delivery.kind === 'lessons_added' ||
      delivery.kind === 'premium_content'
    ) {
      const ids = (delivery.data.lessons ?? []).map((lesson) => lesson.id);
      const existing = await manager.query<
        Array<{ id: string; premium: boolean }>
      >(
        `SELECT l.id, l."esPremium" AS premium FROM lessons l JOIN course_modules m ON m.id = l."moduloId"
         WHERE l.id = ANY($1::uuid[]) AND m."cursoId" = $2
         AND (l."esPremium" = false OR $3 = true)
         AND ($4 <> 'premium_content' OR l."esPremium" = true)`,
        [ids, courseId, rows[0].hasPremium, delivery.kind],
      );
      const visible = new Set(existing.map((lesson) => lesson.id));
      delivery.data = {
        ...delivery.data,
        lessons: delivery.data.lessons?.filter((lesson) =>
          visible.has(lesson.id),
        ),
      };
      if (!delivery.data.lessons?.length) return null;
    }
    if (
      delivery.kind === 'evaluation_opened' ||
      delivery.kind === 'evaluation_closed' ||
      delivery.kind === 'evaluation_reminder'
    ) {
      const evaluations = await manager.query<
        NotificationSnapshot['evaluations']
      >(
        `SELECT e.id, e.titulo AS title, e."moduloId" AS "moduleId",
         m."cursoId" AS "courseId", e.activo AS active,
         e."fechaInicio" AS "startsAt", e."fechaFin" AS "endsAt"
         FROM evaluations e JOIN course_modules m ON m.id = e."moduloId"
         WHERE e.id = $1 AND m."cursoId" = $2 AND e."moduloId" = $3`,
        [evaluationId, courseId, moduleId],
      );
      const evaluation = evaluations[0];
      if (!evaluation) return null;
      const state = evaluationNoticeState(evaluation, true, now);
      if (delivery.kind === 'evaluation_reminder') {
        const minutes = delivery.data.reminderMinutes;
        if (minutes !== 60 && minutes !== 30) return null;
        const target = evaluation.startsAt.getTime() - minutes * 60_000;
        if (
          state !== 'scheduled' ||
          evaluation.startsAt.toISOString() !== delivery.data.startsAt ||
          now.getTime() < target ||
          now.getTime() >= target + 5 * 60_000
        )
          return null;
      } else if ((state === 'open') !== (delivery.kind === 'evaluation_opened'))
        return null;
      delivery.data = {
        ...delivery.data,
        evaluationTitle: evaluation.title,
        startsAt: evaluation.startsAt.toISOString(),
        endsAt: evaluation.endsAt.toISOString(),
      };
    }
    return rows[0];
  }

  saveDelivery(
    manager: EntityManager,
    delivery: CourseNotificationDelivery,
  ): Promise<CourseNotificationDelivery> {
    return manager.getRepository(CourseNotificationDelivery).save(delivery);
  }

  private donationInvitationKey(now: Date): string {
    return `donation-invitation:${Math.floor(now.getTime() / 120_000)}`;
  }

  private async loadSnapshot(
    manager: EntityManager,
  ): Promise<NotificationSnapshot> {
    // La transacción comparte una conexión; pg no admite consultas simultáneas.
    const courses = await manager.query<NotificationSnapshot['courses']>(
      'SELECT id, titulo AS title, activo AS active FROM courses',
    );
    const lessons = await manager.query<NotificationSnapshot['lessons']>(
      `SELECT l.id, l.titulo AS title, l."moduloId" AS "moduleId", l."esPremium" AS premium,
         m.titulo AS "moduleTitle", m."cursoId" AS "courseId"
         FROM lessons l JOIN course_modules m ON m.id = l."moduloId" JOIN courses c ON c.id = m."cursoId"`,
    );
    const evaluations = await manager.query<
      NotificationSnapshot['evaluations']
    >(
      `SELECT e.id, e.titulo AS title, e."moduloId" AS "moduleId",
         m."cursoId" AS "courseId", e.activo AS active,
         e."fechaInicio" AS "startsAt", e."fechaFin" AS "endsAt"
         FROM evaluations e JOIN course_modules m ON m.id = e."moduloId" JOIN courses c ON c.id = m."cursoId"`,
    );
    const students = await manager.query<NotificationSnapshot['students']>(
      "SELECT id FROM users WHERE role = 'student'",
    );
    const enrollments = await manager.query<
      NotificationSnapshot['enrollments']
    >(
      `SELECT id, "userId", "courseId" FROM course_enrollments WHERE status = 'approved'`,
    );
    const moduleAccesses = await manager.query<
      NotificationSnapshot['moduleAccesses']
    >(
      `SELECT "userId", "moduleId", "enrollmentId" FROM module_accesses WHERE status = 'approved'`,
    );
    const premiumDonors = await manager.query<
      NonNullable<NotificationSnapshot['premiumDonors']>
    >(
      `SELECT DISTINCT ON ("userId") "userId", id AS "donationId" FROM donations
       WHERE status = 'succeeded' AND "userId" IS NOT NULL
       ORDER BY "userId", "donatedAt" ASC NULLS LAST, "createdAt" ASC, id ASC`,
    );
    const results = await manager.query<
      NonNullable<NotificationSnapshot['results']>
    >(
      `SELECT a.id, ce."userId", c.id AS "courseId", e."moduloId" AS "moduleId",
       e.id AS "evaluationId", e.titulo AS "evaluationTitle", a."numeroIntento" AS "attemptNumber",
       a.calificacion::float8 AS grade, a."puntajeObtenido"::float8 AS score, a."puntajeMaximo"::float8 AS "maxScore",
       a.aprobado AS passed, (a.estado IN ('completed', 'expired')) AS finished
       FROM evaluation_attempts a JOIN course_enrollments ce ON ce.id = a."inscripcionId"
       JOIN evaluations e ON e.id = a."evaluacionId" JOIN course_modules m ON m.id = e."moduloId"
       JOIN courses c ON c.id = m."cursoId" AND c.id = ce."courseId"`,
    );
    return {
      courses,
      lessons,
      evaluations,
      students,
      enrollments,
      moduleAccesses,
      premiumDonors,
      results,
    };
  }
}
