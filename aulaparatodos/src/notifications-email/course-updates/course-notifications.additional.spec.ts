import { describe, expect, it } from '@jest/globals';
import { planCourseNotifications } from './course-notifications.planner';
import type { NotificationSnapshot } from './course-notifications.types';

const now = new Date('2026-12-14T12:00:00Z');
function fixture(): NotificationSnapshot {
  return {
    courses: [{ id: 'course', title: 'Informática', active: true }],
    lessons: [],
    evaluations: [
      {
        id: 'evaluation',
        title: 'Evaluación',
        moduleId: 'module',
        courseId: 'course',
        active: true,
        startsAt: new Date('2026-12-14T14:00:00Z'),
        endsAt: new Date('2026-12-14T15:00:00Z'),
      },
    ],
    students: [{ id: 'student' }, { id: 'donor' }, { id: 'enrolled-donor' }],
    enrollments: [
      { id: 'enrollment', userId: 'student', courseId: 'course' },
      { id: 'donor-enrollment', userId: 'enrolled-donor', courseId: 'course' },
    ],
    moduleAccesses: [
      { enrollmentId: 'enrollment', userId: 'student', moduleId: 'module' },
      {
        enrollmentId: 'donor-enrollment',
        userId: 'enrolled-donor',
        moduleId: 'module',
      },
    ],
    premiumDonors: [],
    results: [],
  };
}

describe('Avisos Premium', () => {
  it('avisa el beneficio una sola vez al confirmarse la primera donación', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.premiumDonors = [{ userId: 'donor', donationId: 'payment' }];
    const result = planCourseNotifications(snapshot, baseline, now);
    expect(result.notifications).toMatchObject([
      { kind: 'premium_unlocked', userIds: ['donor'] },
    ]);
    expect(
      planCourseNotifications(snapshot, result.checkpoint, now).notifications,
    ).toEqual([]);
  });

  it('no reanuncia el beneficio con cada pago y permite avisar una rehabilitación posterior a un reembolso', () => {
    const snapshot = fixture();
    snapshot.premiumDonors = [{ userId: 'donor', donationId: 'payment' }];
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.premiumDonors = [
      { userId: 'donor', donationId: 'second-payment' },
    ];
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications,
    ).toEqual([]);
    snapshot.premiumDonors = [];
    const revoked = planCourseNotifications(snapshot, baseline, now).checkpoint;
    snapshot.premiumDonors = [{ userId: 'donor', donationId: 'new-payment' }];
    expect(
      planCourseNotifications(snapshot, revoked, now).notifications[0],
    ).toMatchObject({
      kind: 'premium_unlocked',
      eventKey: 'premium:new-payment',
    });
  });

  it('avisa a donantes sin inscripción y agrupa todo el contenido en un solo correo para donantes inscriptos', () => {
    const snapshot = fixture();
    snapshot.premiumDonors = [
      { userId: 'donor', donationId: 'payment' },
      { userId: 'enrolled-donor', donationId: 'other-payment' },
    ];
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.lessons = [
      {
        id: 'free',
        title: 'Clase estándar',
        moduleId: 'module',
        moduleTitle: 'Inicio',
        courseId: 'course',
        premium: false,
      },
      {
        id: 'premium',
        title: 'Clase Premium',
        moduleId: 'module',
        moduleTitle: 'Inicio',
        courseId: 'course',
        premium: true,
      },
    ];
    const result = planCourseNotifications(snapshot, baseline, now);
    expect(result.notifications).toHaveLength(3);
    const regular = result.notifications.find((notice) =>
      notice.userIds.includes('student'),
    )!;
    const enrolledDonor = result.notifications.find((notice) =>
      notice.userIds.includes('enrolled-donor'),
    )!;
    const donor = result.notifications.find((notice) =>
      notice.userIds.includes('donor'),
    )!;
    expect(regular.data.lessons?.map((lesson) => lesson.id)).toEqual(['free']);
    expect(enrolledDonor.data.lessons).toHaveLength(2);
    expect(donor).toMatchObject({
      kind: 'premium_content',
      userIds: ['donor'],
    });
    expect(donor.data.lessons?.map((lesson) => lesson.id)).toEqual(['premium']);
  });

  it('no avisa contenido exclusivamente Premium a alumnos que no donaron', () => {
    const snapshot = fixture();
    snapshot.premiumDonors = [{ userId: 'donor', donationId: 'payment' }];
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.lessons.push({
      id: 'premium',
      title: 'Premium',
      moduleId: 'module',
      moduleTitle: 'Inicio',
      courseId: 'course',
      premium: true,
    });
    const notices = planCourseNotifications(
      snapshot,
      baseline,
      now,
    ).notifications;
    expect(notices.map((notice) => notice.userIds).flat()).toEqual(['donor']);
  });
});

describe('Recordatorios previos a evaluaciones', () => {
  it('programa los dos avisos para 60 y 30 minutos antes, una sola vez por alumno', () => {
    const snapshot = fixture();
    const first = planCourseNotifications(snapshot, null, now);
    expect(first.notifications).toHaveLength(2);
    expect(
      first.notifications.map((notice) => notice.readyAt?.toISOString()),
    ).toEqual(['2026-12-14T13:00:00.000Z', '2026-12-14T13:30:00.000Z']);
    expect(
      first.notifications.map((notice) => notice.data.reminderMinutes),
    ).toEqual([60, 30]);
    expect(
      first.notifications.every(
        (notice) => notice.kind === 'evaluation_reminder',
      ),
    ).toBe(true);
    expect(
      planCourseNotifications(snapshot, first.checkpoint, now).notifications,
    ).toEqual([]);
  });

  it('incluye inscripciones aprobadas posteriormente sin repetir avisos a los demás alumnos', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.enrollments.push({
      id: 'late',
      userId: 'donor',
      courseId: 'course',
    });
    snapshot.moduleAccesses.push({
      enrollmentId: 'late',
      userId: 'donor',
      moduleId: 'module',
    });
    const result = planCourseNotifications(
      snapshot,
      baseline,
      new Date('2026-12-14T13:15:00Z'),
    );
    expect(result.notifications).toMatchObject([
      {
        kind: 'evaluation_reminder',
        userIds: ['donor'],
        data: { reminderMinutes: 30 },
      },
    ]);
  });

  it('programa nuevos avisos al cambiar la fecha de apertura', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now);
    snapshot.evaluations[0].startsAt = new Date('2026-12-15T14:00:00Z');
    snapshot.evaluations[0].endsAt = new Date('2026-12-15T15:00:00Z');
    const result = planCourseNotifications(snapshot, baseline.checkpoint, now);
    expect(result.notifications).toHaveLength(2);
    expect(result.notifications[0].eventKey).not.toBe(
      baseline.notifications[0].eventKey,
    );
  });

  it('no duplica avisos si se deshabilita y vuelve a habilitar una evaluación con la misma fecha', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.evaluations[0].active = false;
    const inactive = planCourseNotifications(
      snapshot,
      baseline,
      now,
    ).checkpoint;
    snapshot.evaluations[0].active = true;
    expect(
      planCourseNotifications(snapshot, inactive, now).notifications,
    ).toEqual([]);
  });

  it('omite recordatorios atrasados si el proceso estuvo detenido', () => {
    const snapshot = fixture();
    const result = planCourseNotifications(
      snapshot,
      null,
      new Date('2026-12-14T13:45:00Z'),
    );
    expect(result.notifications).toEqual([]);
  });
});

describe('Resultados privados de evaluaciones', () => {
  function attempt(grade: number | null = null, passed: boolean | null = null) {
    return {
      id: 'attempt',
      userId: 'student',
      courseId: 'course',
      moduleId: 'module',
      evaluationId: 'evaluation',
      evaluationTitle: 'Evaluación',
      attemptNumber: 1,
      grade,
      score: grade === null ? null : grade / 10,
      maxScore: 10,
      passed,
      finished: grade !== null,
    };
  }

  it.each([
    [86.5, true],
    [0, false],
    [45.25, false],
  ] as const)(
    'envía la nota %s y el resultado %s solo al dueño del intento',
    (grade, passed) => {
      const snapshot = fixture();
      snapshot.results = [attempt()];
      const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
      snapshot.results = [attempt(grade, passed)];
      const result = planCourseNotifications(snapshot, baseline, now);
      expect(result.notifications).toMatchObject([
        {
          kind: 'evaluation_result',
          userIds: ['student'],
          data: { grade, passed, attemptNumber: 1 },
        },
      ]);
      expect(
        planCourseNotifications(snapshot, result.checkpoint, now).notifications,
      ).toEqual([]);
    },
  );

  it('no envía intentos pendientes de corrección ni notas históricas al incorporar la funcionalidad', () => {
    const snapshot = fixture();
    snapshot.results = [attempt(80, true)];
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    delete baseline.results;
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications,
    ).toEqual([]);
    snapshot.results = [attempt()];
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications,
    ).toEqual([]);
  });

  it('conserva el aviso del resultado propio aunque la inscripción ya no esté aprobada', () => {
    const snapshot = fixture();
    snapshot.results = [attempt()];
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.results = [attempt(80, true)];
    snapshot.enrollments = [];
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications,
    ).toMatchObject([{ kind: 'evaluation_result', userIds: ['student'] }]);
  });
});
