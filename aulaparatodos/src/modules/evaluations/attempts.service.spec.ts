jest.mock('./attempts.repository', () => ({ AttemptsRepository: class {} }));
jest.mock('../lesson-progress/lesson-progress.service', () => ({
  LessonProgressService: class {},
  evaluationProgressReadiness: (progress: { clasesAccesibles: number; clasesPendientes: number; clasesCompletadas: number }) => ({
    habilitada: progress.clasesAccesibles > 0 && progress.clasesPendientes === 0,
    clasesRequeridas: progress.clasesAccesibles,
    clasesCompletadas: progress.clasesCompletadas,
    clasesPendientes: progress.clasesPendientes,
  }),
}));

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AttemptsService } from './attempts.service';
import { AttemptsRepository } from './attempts.repository';
import { LessonProgressService } from '../lesson-progress/lesson-progress.service';
import { EnrollmentStatus } from '../../course-enrollments/entities/course-enrollment.entity';

describe('AttemptsService.start', () => {
  it('rechaza un inicio directo de intento cuando faltan clases requeridas', async () => {
    const enrollment = {
      id: 'enrollment-1',
      userId: 'student-1',
      courseId: 'course-1',
      status: EnrollmentStatus.APPROVED,
    };
    const manager = {} as never;
    const attemptsRepository = {
      transaction: jest.fn((callback: (manager: never) => Promise<unknown>) => callback(manager)),
      lockEvaluation: jest.fn().mockResolvedValue({ id: 'evaluation-1', moduloId: 'module-1' }),
      validateStudentAccess: jest.fn().mockResolvedValue(enrollment),
      findByEvaluationAndEnrollment: jest.fn(),
    } as unknown as AttemptsRepository;
    const lessonProgressService = {
      getModuleProgressForEnrollment: jest.fn().mockResolvedValue({
        moduloId: 'module-1',
        clasesAccesibles: 2,
        clasesCompletadas: 1,
        clasesPendientes: 1,
      }),
    } as unknown as LessonProgressService;
    const service = new AttemptsService(attemptsRepository, lessonProgressService);

    const startRequest = service.start('evaluation-1', 'student-1');
    await expect(startRequest).rejects.toBeInstanceOf(ForbiddenException);
    await expect(startRequest).rejects.toThrow(
      'Completá las 1 clases requeridas pendientes antes de iniciar la evaluación',
    );
    expect(attemptsRepository.validateStudentAccess).toHaveBeenCalled();
    expect(lessonProgressService.getModuleProgressForEnrollment).toHaveBeenCalledWith(
      'module-1',
      enrollment,
      manager,
    );
    expect(attemptsRepository.findByEvaluationAndEnrollment).not.toHaveBeenCalled();
  });

  it('conserva el bloqueo por fecha de inicio aunque el progreso esté completo', async () => {
    const enrollment = {
      id: 'enrollment-1', userId: 'student-1', courseId: 'course-1',
      status: EnrollmentStatus.APPROVED,
    };
    const repository = {
      transaction: jest.fn((callback: (manager: never) => Promise<unknown>) => callback({} as never)),
      lockEvaluation: jest.fn().mockResolvedValue({
        id: 'evaluation-1', moduloId: 'module-1',
        fechaInicio: new Date(Date.now() + 60_000),
        fechaFin: new Date(Date.now() + 120_000),
        intentosMaximos: 2,
      }),
      validateStudentAccess: jest.fn().mockResolvedValue(enrollment),
      findByEvaluationAndEnrollment: jest.fn().mockResolvedValue([]),
    } as unknown as AttemptsRepository;
    const progress = {
      getModuleProgressForEnrollment: jest.fn().mockResolvedValue({
        clasesAccesibles: 1, clasesCompletadas: 1, clasesPendientes: 0,
      }),
    } as unknown as LessonProgressService;
    const service = new AttemptsService(repository, progress);

    await expect(service.start('evaluation-1', 'student-1')).rejects.toThrow(
      'La evaluación todavía no está disponible',
    );
  });

  it('conserva el bloqueo de inicio si la evaluación no tiene preguntas', async () => {
    const enrollment = {
      id: 'enrollment-1', userId: 'student-1', courseId: 'course-1',
      status: EnrollmentStatus.APPROVED,
    };
    const repository = {
      transaction: jest.fn((callback: (manager: never) => Promise<unknown>) => callback({} as never)),
      lockEvaluation: jest.fn().mockResolvedValue({
        id: 'evaluation-1', moduloId: 'module-1',
        fechaInicio: new Date(Date.now() - 60_000),
        fechaFin: new Date(Date.now() + 60_000),
        intentosMaximos: 2,
      }),
      validateStudentAccess: jest.fn().mockResolvedValue(enrollment),
      findByEvaluationAndEnrollment: jest.fn().mockResolvedValue([]),
      getQuestions: jest.fn().mockResolvedValue([]),
    } as unknown as AttemptsRepository;
    const progress = {
      getModuleProgressForEnrollment: jest.fn().mockResolvedValue({
        clasesAccesibles: 1, clasesCompletadas: 1, clasesPendientes: 0,
      }),
    } as unknown as LessonProgressService;
    const service = new AttemptsService(repository, progress);

    const startRequest = service.start('evaluation-1', 'student-1');
    await expect(startRequest).rejects.toBeInstanceOf(BadRequestException);
    await expect(startRequest).rejects.toThrow(
      'La evaluación no contiene preguntas',
    );
  });
});
