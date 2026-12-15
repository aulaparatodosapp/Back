jest.mock('./evaluations.repository', () => ({ EvaluationsRepository: class {} }));
jest.mock('../modules/modules.service', () => ({ ModulesService: class {} }));
jest.mock('../lesson-progress/lesson-progress.service', () => ({
  LessonProgressService: class {},
  evaluationProgressReadiness: (progress: { clasesAccesibles: number; clasesCompletadas: number; clasesPendientes: number }) => ({
    habilitada: progress.clasesAccesibles > 0 && progress.clasesPendientes === 0,
    clasesRequeridas: progress.clasesAccesibles,
    clasesCompletadas: progress.clasesCompletadas,
    clasesPendientes: progress.clasesPendientes,
  }),
}));

import { EvaluationsService } from './evaluations.service';
import { Evaluation } from './entities/evaluation.entity';
import { EvaluationProgressReadiness } from '../lesson-progress/lesson-progress.service';

describe('EvaluationsService.findByModule', () => {
  it('sigue consultando solo evaluaciones publicadas y adjunta el progreso de las clases requeridas', async () => {
    const evaluation = { id: 'evaluation-1', moduloId: 'module-1', activo: true } as Evaluation;
    const evaluationsRepository = {
      findByModule: jest.fn().mockResolvedValue([evaluation]),
    };
    const modulesService = { findOne: jest.fn().mockResolvedValue({ id: 'module-1' }) };
    const readiness = {
      habilitada: false,
      clasesRequeridas: 2,
      clasesCompletadas: 1,
      clasesPendientes: 1,
    } satisfies EvaluationProgressReadiness;
    const lessonProgressService = {
      getModuleProgress: jest.fn().mockResolvedValue({
        clasesAccesibles: 2,
        clasesCompletadas: 1,
        clasesPendientes: 1,
      }),
    };
    const service = new EvaluationsService(
      evaluationsRepository as never,
      modulesService as never,
      lessonProgressService as never,
    );

    await expect(service.findByModule('module-1', 'student-1')).resolves.toEqual([
      { ...evaluation, progresoModulo: readiness },
    ]);
    expect(evaluationsRepository.findByModule).toHaveBeenCalledWith('module-1', true);
    expect(lessonProgressService.getModuleProgress).toHaveBeenCalledWith('module-1', 'student-1');
  });
});
