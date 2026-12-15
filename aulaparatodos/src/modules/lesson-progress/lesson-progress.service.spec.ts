jest.mock('./lesson-progress.repository', () => ({ LessonProgressRepository: class {} }));
jest.mock('../../donations/premium-access.service', () => ({ PremiumAccessService: class {} }));

import { LessonProgressService, evaluationProgressReadiness } from './lesson-progress.service';
import { EnrollmentStatus, CourseEnrollment } from '../../course-enrollments/entities/course-enrollment.entity';
import { CourseModule } from '../modules/entities/course-module.entity';
import { Lesson } from '../lessons/entities/lesson.entity';
import { LessonProgress } from './entities/lesson-progress.entity';

describe('evaluation progress readiness', () => {
  const enrollment = {
    id: 'enrollment-1',
    userId: 'student-1',
    courseId: 'course-1',
    status: EnrollmentStatus.APPROVED,
  } as CourseEnrollment;
  const module = {
    id: 'module-1',
    cursoId: 'course-1',
    titulo: 'Módulo',
    orden: 1,
    curso: { activo: true },
  } as CourseModule;
  const normalLesson = {
    id: 'normal-1', moduloId: 'module-1', titulo: 'Normal', orden: 1, esPremium: false,
  } as Lesson;
  const premiumLesson = {
    id: 'premium-1', moduloId: 'module-1', titulo: 'Premium', orden: 2, esPremium: true,
  } as Lesson;
  const completion = { lessonId: normalLesson.id } as LessonProgress;

  async function readiness(
    hasPremiumAccess: boolean,
    lessons: Lesson[],
    completions: LessonProgress[],
  ) {
    const repository = {
      findModule: jest.fn().mockResolvedValue(module),
      findApprovedModuleAccess: jest.fn().mockResolvedValue({ id: 'access-1' }),
      findLessonsByModule: jest.fn().mockResolvedValue(lessons),
      findCompletionsByEnrollment: jest.fn().mockResolvedValue(completions),
    };
    const premiumAccess = {
      hasPremiumAccess: jest.fn().mockResolvedValue(hasPremiumAccess),
    };
    const service = new LessonProgressService(repository as never, premiumAccess as never);
    const progress = await service.getModuleProgressForEnrollment('module-1', enrollment);
    return { progress, readiness: evaluationProgressReadiness(progress), repository };
  }

  it('habilita al alumno no premium con todas las clases normales completas aunque haya clases premium bloqueadas', async () => {
    const result = await readiness(false, [normalLesson, premiumLesson], [completion]);

    expect(result.progress.clasesAccesibles).toBe(1);
    expect(result.progress.clasesBloqueadas).toBe(1);
    expect(result.readiness).toEqual({
      habilitada: true,
      clasesRequeridas: 1,
      clasesCompletadas: 1,
      clasesPendientes: 0,
    });
  });

  it('mantiene bloqueado al alumno premium si tiene una clase premium pendiente', async () => {
    const result = await readiness(true, [normalLesson, premiumLesson], [completion]);

    expect(result.readiness.habilitada).toBe(false);
    expect(result.readiness.clasesPendientes).toBe(1);
  });

  it('mantiene bloqueada la evaluación si quedan clases requeridas pendientes', async () => {
    const result = await readiness(false, [normalLesson], []);

    expect(result.readiness.habilitada).toBe(false);
    expect(result.readiness.clasesPendientes).toBe(1);
  });

  it('no habilita una evaluación cuando el módulo no tiene clases accesibles requeridas', async () => {
    const result = await readiness(false, [premiumLesson], []);

    expect(result.readiness.habilitada).toBe(false);
    expect(result.readiness.clasesRequeridas).toBe(0);
  });
});
