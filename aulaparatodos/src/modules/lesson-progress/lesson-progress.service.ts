import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';

import { LessonProgressRepository } from './lesson-progress.repository';
import { PremiumAccessService } from '../../donations/premium-access.service';

import {
  CourseEnrollment,
  EnrollmentStatus,
} from '../../course-enrollments/entities/course-enrollment.entity';

import {
  ModuleAccessStatus,
} from '../../course-enrollments/entities/module-access.entity';

import { Course } from '../courses/entities/course.entity';
import { CourseModule } from '../modules/entities/course-module.entity';
import { Lesson } from '../lessons/entities/lesson.entity';

import {
  LessonProgress,
} from './entities/lesson-progress.entity';

import {
  CompleteLessonResponseDto,
  LessonProgressItemDto,
  ProgressSummaryDto,
  ModuleProgressResponseDto,
  CourseProgressResponseDto,
  AdminCourseProgressResponseDto,
} from './dto/lesson-progress.dto';
import { EntityManager } from 'typeorm';

export interface EvaluationProgressReadiness {
  habilitada: boolean;
  clasesRequeridas: number;
  clasesCompletadas: number;
  clasesPendientes: number;
}

export function evaluationProgressReadiness(
  progress: Pick<ModuleProgressResponseDto, 'clasesAccesibles' | 'clasesCompletadas' | 'clasesPendientes'>,
): EvaluationProgressReadiness {
  return {
    habilitada:
      progress.clasesAccesibles > 0 &&
      progress.clasesPendientes === 0,
    clasesRequeridas: progress.clasesAccesibles,
    clasesCompletadas: progress.clasesCompletadas,
    clasesPendientes: progress.clasesPendientes,
  };
}

@Injectable()
export class LessonProgressService {
  constructor(
    private readonly lessonProgressRepository: LessonProgressRepository,
    private readonly premiumAccessService: PremiumAccessService,
  ) {}

  // Marcar una clase como completada
  async completeLesson(
    lessonId: string,
    userId: string,
  ): Promise<CompleteLessonResponseDto> {
    return await this.lessonProgressRepository.transaction(
      async (manager) => {
        const lesson =
          await this.lessonProgressRepository.findLesson(
            lessonId,
            manager,
          );

        if (!lesson || !lesson.modulo.curso.activo) {
          throw new NotFoundException(
            'Clase educativa no encontrada',
          );
        }

        const enrollment =
          await this.lessonProgressRepository.findEnrollmentByUserAndCourse(
            userId,
            lesson.modulo.cursoId,
            manager,
          );

        this.validateApprovedEnrollment(enrollment);

        const lockedEnrollment =
          await this.lessonProgressRepository.lockEnrollment(
            manager,
            enrollment.id,
          );

        this.validateApprovedEnrollment(lockedEnrollment);

        const course =
          await this.lessonProgressRepository.lockCourse(
            manager,
            lesson.modulo.cursoId,
          );

        if (!course || !course.activo) {
          throw new NotFoundException(
            'Curso educativo no encontrado',
          );
        }

        const currentLesson =
          await this.lessonProgressRepository.findLesson(
            lessonId,
            manager,
          );

        if (
          !currentLesson ||
          currentLesson.modulo.cursoId !== course.id
        ) {
          throw new NotFoundException(
            'Clase educativa no encontrada',
          );
        }

        const moduleAccess =
          await this.lessonProgressRepository.lockModuleAccess(
            manager,
            lockedEnrollment.id,
            userId,
            currentLesson.moduloId,
          );

        if (
          !moduleAccess ||
          moduleAccess.status !== ModuleAccessStatus.APPROVED
        ) {
          throw new ForbiddenException(
            'No tenés acceso aprobado a este módulo',
          );
        }

        if (currentLesson.esPremium) {
          const hasPremiumAccess =
            await this.premiumAccessService.hasPremiumAccess(
              userId,
              manager,
            );

          if (!hasPremiumAccess) {
            throw new ForbiddenException(
              'No tenés acceso al contenido premium de esta clase',
            );
          }
        }

        const existingCompletion =
          await this.lessonProgressRepository.findCompletion(
            lockedEnrollment.id,
            lessonId,
            manager,
          );

        if (existingCompletion) {
          return this.toCompleteLessonResponse(
            existingCompletion,
          );
        }

        const completion =
          await this.lessonProgressRepository.completeLesson(
            manager,
            lockedEnrollment.id,
            lessonId,
          );

        return this.toCompleteLessonResponse(completion);
      },
    );
  }

  // Consultar el progreso de un módulo
  async getModuleProgress(
    moduleId: string,
    userId: string,
  ): Promise<ModuleProgressResponseDto> {
    const module =
      await this.lessonProgressRepository.findModule(moduleId);

    if (!module || !module.curso.activo) {
      throw new NotFoundException(
        'Módulo educativo no encontrado',
      );
    }

    const enrollment =
      await this.lessonProgressRepository.findEnrollmentByUserAndCourse(
        userId,
        module.cursoId,
      );

    this.validateApprovedEnrollment(enrollment);

    return this.getModuleProgressForEnrollment(
      moduleId,
      enrollment,
    );
  }

  async getModuleProgressForEnrollment(
    moduleId: string,
    enrollment: CourseEnrollment,
    manager?: EntityManager,
  ): Promise<ModuleProgressResponseDto> {
    const module =
      await this.lessonProgressRepository.findModule(
        moduleId,
        manager,
      );

    if (!module || !module.curso.activo) {
      throw new NotFoundException(
        'Módulo educativo no encontrado',
      );
    }

    this.validateApprovedEnrollment(enrollment);

    if (enrollment.courseId !== module.cursoId) {
      throw new ForbiddenException(
        'La inscripción no corresponde al módulo solicitado',
      );
    }

    const moduleAccess =
      await this.lessonProgressRepository.findApprovedModuleAccess(
        enrollment.id,
        enrollment.userId,
        moduleId,
        manager,
      );

    const hasPremiumAccess =
      await this.premiumAccessService.hasPremiumAccess(
        enrollment.userId,
        manager,
      );

    const lessons =
      await this.lessonProgressRepository.findLessonsByModule(
        moduleId,
        manager,
      );

    const completions =
      await this.lessonProgressRepository.findCompletionsByEnrollment(
        enrollment.id,
        manager,
      );

    const completionMap =
      this.createCompletionMap(completions);

    return this.buildModuleProgress(
      module,
      lessons,
      completionMap,
      Boolean(moduleAccess),
      hasPremiumAccess,
    );
  }

  // Consultar el progreso de un curso
  async getCourseProgress(
    courseId: string,
    userId: string,
  ): Promise<CourseProgressResponseDto> {
    const course =
      await this.lessonProgressRepository.findCourse(courseId);

    if (!course || !course.activo) {
      throw new NotFoundException(
        'Curso educativo no encontrado',
      );
    }

    const enrollment =
      await this.lessonProgressRepository.findEnrollmentByUserAndCourse(
        userId,
        courseId,
      );

    this.validateApprovedEnrollment(enrollment);

    return await this.buildCourseProgress(
      course,
      enrollment,
    );
  }

  // Consultar el progreso de una inscripción como administrador
  async getEnrollmentProgressAdmin(
    enrollmentId: string,
  ): Promise<AdminCourseProgressResponseDto> {
    const enrollment =
      await this.lessonProgressRepository.findEnrollmentById(
        enrollmentId,
      );

    if (!enrollment) {
      throw new NotFoundException(
        'Inscripción no encontrada',
      );
    }

    const progress = await this.buildCourseProgress(
      enrollment.course,
      enrollment,
    );

    return {
      ...progress,
      estudianteId: enrollment.userId,
      nombreEstudiante: [
        enrollment.user.name,
        enrollment.user.lastName,
      ]
        .filter(Boolean)
        .join(' '),
      emailEstudiante: enrollment.user.email,
      estadoInscripcion: enrollment.status,
    };
  }

  // Construir el progreso general de un curso
  private async buildCourseProgress(
    course: Course,
    enrollment: CourseEnrollment,
  ): Promise<CourseProgressResponseDto> {
    const [
      modules,
      lessons,
      moduleAccesses,
      completions,
      hasPremiumAccess,
    ] = await Promise.all([
      this.lessonProgressRepository.findModulesByCourse(
        course.id,
      ),
      this.lessonProgressRepository.findLessonsByCourse(
        course.id,
      ),
      this.lessonProgressRepository.findApprovedModuleAccesses(
        enrollment.id,
        enrollment.userId,
      ),
      this.lessonProgressRepository.findCompletionsByEnrollment(
        enrollment.id,
      ),
      this.premiumAccessService.hasPremiumAccess(
        enrollment.userId,
      ),
    ]);

    const approvedModuleIds = new Set(
      moduleAccesses.map((access) => access.moduleId),
    );

    const completionMap =
      this.createCompletionMap(completions);

    const lessonsByModule = new Map<string, Lesson[]>();

    for (const lesson of lessons) {
      const moduleLessons =
        lessonsByModule.get(lesson.moduloId) ?? [];

      moduleLessons.push(lesson);

      lessonsByModule.set(
        lesson.moduloId,
        moduleLessons,
      );
    }

    const enrollmentApproved =
      enrollment.status === EnrollmentStatus.APPROVED;

    const moduleProgress = modules.map((module) =>
      this.buildModuleProgress(
        module,
        lessonsByModule.get(module.id) ?? [],
        completionMap,
        course.activo &&
          enrollmentApproved &&
          approvedModuleIds.has(module.id),
        hasPremiumAccess,
      ),
    );

    const totals = moduleProgress.reduce(
      (accumulator, module) => ({
        totalClases:
          accumulator.totalClases + module.totalClases,
        clasesAccesibles:
          accumulator.clasesAccesibles +
          module.clasesAccesibles,
        clasesCompletadas:
          accumulator.clasesCompletadas +
          module.clasesCompletadas,
      }),
      {
        totalClases: 0,
        clasesAccesibles: 0,
        clasesCompletadas: 0,
      },
    );

    const summary = this.calculateSummary(
      totals.totalClases,
      totals.clasesAccesibles,
      totals.clasesCompletadas,
    );

    return {
      cursoId: course.id,
      inscripcionId: enrollment.id,
      titulo: course.titulo,
      accesoPremium: hasPremiumAccess,
      ...summary,
      modulos: moduleProgress,
    };
  }

  // Construir el progreso de un módulo
  private buildModuleProgress(
    module: CourseModule,
    lessons: Lesson[],
    completionMap: Map<string, LessonProgress>,
    moduleAccessApproved: boolean,
    hasPremiumAccess: boolean,
  ): ModuleProgressResponseDto {
    let accessibleLessons = 0;
    let completedAccessibleLessons = 0;

    const lessonItems: LessonProgressItemDto[] =
      lessons.map((lesson) => {
        const completion = completionMap.get(lesson.id);

        const accessible =
          moduleAccessApproved &&
          (!lesson.esPremium || hasPremiumAccess);

        if (accessible) {
          accessibleLessons++;

          if (completion) {
            completedAccessibleLessons++;
          }
        }

        return {
          lessonId: lesson.id,
          titulo: lesson.titulo,
          orden: lesson.orden,
          esPremium: lesson.esPremium,
          completada: Boolean(completion),
          fechaCompletada:
            completion?.fechaCompletada ?? null,
        };
      });

    const summary = this.calculateSummary(
      lessons.length,
      accessibleLessons,
      completedAccessibleLessons,
    );

    return {
      moduloId: module.id,
      titulo: module.titulo,
      orden: module.orden,
      accesoHabilitado: moduleAccessApproved,
      ...summary,
      clases: lessonItems,
    };
  }

  // Calcular contadores y porcentaje
  private calculateSummary(
    totalLessons: number,
    accessibleLessons: number,
    completedLessons: number,
  ): ProgressSummaryDto {
    const percentage =
      accessibleLessons === 0
        ? 0
        : Math.round(
            (completedLessons / accessibleLessons) * 10000,
          ) / 100;

    return {
      totalClases: totalLessons,
      clasesAccesibles: accessibleLessons,
      clasesBloqueadas: totalLessons - accessibleLessons,
      clasesCompletadas: completedLessons,
      clasesPendientes:
        accessibleLessons - completedLessons,
      porcentajeProgreso: percentage,
    };
  }

  // Indexar las finalizaciones por ID de clase
  private createCompletionMap(
    completions: LessonProgress[],
  ): Map<string, LessonProgress> {
    return new Map(
      completions.map((completion) => [
        completion.lessonId,
        completion,
      ]),
    );
  }

  // Validar que la inscripción exista y esté aprobada
  private validateApprovedEnrollment(
    enrollment: CourseEnrollment | null,
  ): asserts enrollment is CourseEnrollment {
    if (
      !enrollment ||
      enrollment.status !== EnrollmentStatus.APPROVED
    ) {
      throw new ForbiddenException(
        'Necesitás una inscripción aprobada para acceder al progreso',
      );
    }
  }

  // Construir la respuesta de finalización
  private toCompleteLessonResponse(
    completion: LessonProgress,
  ): CompleteLessonResponseDto {
    return {
      lessonId: completion.lessonId,
      inscripcionId: completion.inscripcionId,
      completada: true,
      fechaCompletada: completion.fechaCompletada,
    };
  }
}
