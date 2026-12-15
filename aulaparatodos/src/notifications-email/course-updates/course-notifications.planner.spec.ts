import { describe, expect, it } from '@jest/globals';
import { planCourseNotifications } from './course-notifications.planner';
import type { NotificationSnapshot } from './course-notifications.types';

const now = new Date('2026-12-14T12:00:00Z');
function fixture(): NotificationSnapshot {
  return {
    courses: [{ id: 'course', title: 'Informática', active: true }],
    lessons: [
      {
        id: 'old',
        title: 'Introducción',
        moduleId: 'module',
        moduleTitle: 'Inicio',
        courseId: 'course',
      },
    ],
    evaluations: [
      {
        id: 'evaluation',
        title: 'Evaluación inicial',
        moduleId: 'module',
        courseId: 'course',
        active: true,
        startsAt: new Date('2026-12-14T13:00:00Z'),
        endsAt: new Date('2026-12-14T14:00:00Z'),
      },
    ],
    students: [{ id: 'student' }, { id: 'other' }],
    enrollments: [{ id: 'enrollment', userId: 'student', courseId: 'course' }],
    moduleAccesses: [
      { enrollmentId: 'enrollment', userId: 'student', moduleId: 'module' },
    ],
  };
}

describe('Novedades de cursos', () => {
  it('establece una base sin anunciar contenido histórico, incluso evaluaciones abiertas', () => {
    const snapshot = fixture();
    snapshot.evaluations[0].startsAt = new Date(now.getTime() - 1);
    expect(planCourseNotifications(snapshot, null, now).notifications).toEqual(
      [],
    );
  });

  it('no repite avisos cuando no cambió el contenido', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications,
    ).toEqual([]);
  });

  it('anuncia un curso nuevo activo a todos los alumnos', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.courses.push({ id: 'new', title: 'Curso nuevo', active: true });
    const result = planCourseNotifications(snapshot, baseline, now);
    expect(result.notifications).toMatchObject([
      { kind: 'course_published', userIds: ['student', 'other'] },
    ]);
    expect(
      planCourseNotifications(snapshot, result.checkpoint, now).notifications,
    ).toEqual([]);
  });

  it('espera a que un curso en borrador se publique y no vuelve a anunciarlo al reactivarlo', () => {
    const snapshot = fixture();
    snapshot.courses[0].active = false;
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications,
    ).toEqual([]);
    snapshot.courses[0].active = true;
    const published = planCourseNotifications(snapshot, baseline, now);
    expect(published.notifications[0].kind).toBe('course_published');
    snapshot.courses[0].active = false;
    const inactive = planCourseNotifications(
      snapshot,
      published.checkpoint,
      now,
    );
    snapshot.courses[0].active = true;
    expect(
      planCourseNotifications(snapshot, inactive.checkpoint, now).notifications,
    ).toEqual([]);
  });

  it('agrupa clases de diferentes módulos en un solo aviso del curso y solo a inscriptos', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.lessons.push(
      { ...snapshot.lessons[0], id: 'new-one', title: 'Primera clase' },
      {
        ...snapshot.lessons[0],
        id: 'new-two',
        title: 'Segunda clase',
        moduleTitle: 'Otro módulo',
      },
    );
    const result = planCourseNotifications(snapshot, baseline, now);
    expect(result.notifications).toHaveLength(1);
    expect(result.notifications[0]).toMatchObject({
      kind: 'lessons_added',
      userIds: ['student'],
    });
    expect(result.notifications[0].data.lessons).toHaveLength(2);
    expect(
      planCourseNotifications(snapshot, result.checkpoint, now).notifications,
    ).toEqual([]);
  });

  it('no genera avisos separados para las clases iniciales de un curso recién publicado', () => {
    const snapshot = fixture();
    snapshot.courses[0].active = false;
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.courses[0].active = true;
    snapshot.lessons.push({ ...snapshot.lessons[0], id: 'new' });
    expect(
      planCourseNotifications(snapshot, baseline, now)
        .notifications.filter((notice) => notice.kind !== 'evaluation_reminder')
        .map((notice) => notice.kind),
    ).toEqual(['course_published']);
  });

  it('no anuncia clases de cursos inactivos', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.courses[0].active = false;
    snapshot.lessons.push({ ...snapshot.lessons[0], id: 'new' });
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications,
    ).toEqual([]);
  });

  it('considera la apertura inclusive y el cierre exclusivo según el horario de evaluación', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    const opened = planCourseNotifications(
      snapshot,
      baseline,
      snapshot.evaluations[0].startsAt,
    );
    expect(opened.notifications).toMatchObject([
      { kind: 'evaluation_opened', userIds: ['student'] },
    ]);
    const closed = planCourseNotifications(
      snapshot,
      opened.checkpoint,
      snapshot.evaluations[0].endsAt,
    );
    expect(closed.notifications).toMatchObject([
      { kind: 'evaluation_closed', userIds: ['student'] },
    ]);
    expect(
      planCourseNotifications(
        snapshot,
        closed.checkpoint,
        snapshot.evaluations[0].endsAt,
      ).notifications,
    ).toEqual([]);
  });

  it('avisa cuando un administrador deshabilita una evaluación abierta', () => {
    const snapshot = fixture();
    snapshot.evaluations[0].startsAt = new Date(now.getTime() - 1);
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.evaluations[0].active = false;
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications[0].kind,
    ).toBe('evaluation_closed');
  });

  it('avisa una habilitación inmediata, pero espera el horario de evaluaciones futuras', () => {
    const snapshot = fixture();
    snapshot.evaluations[0].active = false;
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.evaluations[0].active = true;
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications.filter(
        (notice) => notice.kind !== 'evaluation_reminder',
      ),
    ).toEqual([]);
    snapshot.evaluations[0].startsAt = new Date(now.getTime() - 1);
    expect(
      planCourseNotifications(snapshot, baseline, now).notifications[0].kind,
    ).toBe('evaluation_opened');
  });

  it('requiere que el permiso de módulo corresponda a la inscripción aprobada', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.moduleAccesses[0].enrollmentId = 'other-enrollment';
    const result = planCourseNotifications(
      snapshot,
      baseline,
      snapshot.evaluations[0].startsAt,
    );
    expect(result.notifications[0].userIds).toEqual([]);
  });

  it('notifica el cierre si el proceso estuvo detenido durante toda la ventana de evaluación', () => {
    const snapshot = fixture();
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    const result = planCourseNotifications(
      snapshot,
      baseline,
      snapshot.evaluations[0].endsAt,
    );
    expect(result.notifications.map((notice) => notice.kind)).toEqual([
      'evaluation_closed',
    ]);
  });

  it('permite un nuevo aviso de apertura si se reprograma y habilita una evaluación cerrada', () => {
    const snapshot = fixture();
    snapshot.evaluations[0].startsAt = new Date(now.getTime() - 1);
    const baseline = planCourseNotifications(snapshot, null, now).checkpoint;
    snapshot.evaluations[0].active = false;
    const closed = planCourseNotifications(snapshot, baseline, now);
    snapshot.evaluations[0].active = true;
    const reopened = planCourseNotifications(snapshot, closed.checkpoint, now);
    expect(reopened.notifications[0].kind).toBe('evaluation_opened');
    expect(reopened.notifications[0].eventKey).not.toBe(
      closed.notifications[0].eventKey,
    );
  });
});
