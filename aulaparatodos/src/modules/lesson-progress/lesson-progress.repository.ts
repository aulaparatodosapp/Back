import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  Repository,
} from 'typeorm';

import { LessonProgress } from './entities/lesson-progress.entity';
import { Lesson } from '../lessons/entities/lesson.entity';
import { CourseModule } from '../modules/entities/course-module.entity';
import { Course } from '../courses/entities/course.entity';

import {
  CourseEnrollment,
} from '../../course-enrollments/entities/course-enrollment.entity';

import {
  ModuleAccess,
  ModuleAccessStatus,
} from '../../course-enrollments/entities/module-access.entity';

@Injectable()
export class LessonProgressRepository {
  constructor(
    @InjectRepository(LessonProgress)
    private readonly repository: Repository<LessonProgress>,
    private readonly dataSource: DataSource,
  ) {}

  async transaction<T>(
    callback: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return await this.dataSource.transaction(callback);
  }

  // Buscar una clase junto con su módulo y curso
  async findLesson(
    lessonId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Lesson | null> {
    return await manager.findOne(Lesson, {
      where: { id: lessonId },
      relations: {
        modulo: {
          curso: true,
        },
      },
    });
  }

  // Buscar un módulo junto con su curso
  async findModule(
    moduleId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<CourseModule | null> {
    return await manager.findOne(CourseModule, {
      where: { id: moduleId },
      relations: {
        curso: true,
      },
    });
  }

  // Buscar un curso
  async findCourse(
    courseId: string,
  ): Promise<Course | null> {
    return await this.dataSource.manager.findOne(Course, {
      where: { id: courseId },
    });
  }

  // Buscar la inscripción de un estudiante en un curso
  async findEnrollmentByUserAndCourse(
    userId: string,
    courseId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<CourseEnrollment | null> {
    return await manager.findOne(CourseEnrollment, {
      where: {
        userId,
        courseId,
      },
    });
  }

  // Buscar una inscripción por su ID
  async findEnrollmentById(
    enrollmentId: string,
  ): Promise<CourseEnrollment | null> {
    return await this.dataSource.manager.findOne(
      CourseEnrollment,
      {
        where: { id: enrollmentId },
        relations: {
          user: true,
          course: true,
        },
      },
    );
  }

  // Bloquear la inscripción durante el registro de progreso
  async lockEnrollment(
    manager: EntityManager,
    enrollmentId: string,
  ): Promise<CourseEnrollment | null> {
    return await manager.findOne(CourseEnrollment, {
      where: { id: enrollmentId },
      lock: {
        mode: 'pessimistic_write',
      },
    });
  }

  // Bloquear el curso durante el registro de progreso
  async lockCourse(
    manager: EntityManager,
    courseId: string,
  ): Promise<Course | null> {
    return await manager.findOne(Course, {
      where: { id: courseId },
      lock: {
        mode: 'pessimistic_read',
      },
    });
  }

  // Verificar el acceso aprobado a un módulo
  async findApprovedModuleAccess(
    enrollmentId: string,
    userId: string,
    moduleId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ModuleAccess | null> {
    return await manager.findOne(ModuleAccess, {
      where: {
        enrollmentId,
        userId,
        moduleId,
        status: ModuleAccessStatus.APPROVED,
      },
    });
  }

  // Bloquear el acceso al módulo durante la finalización
  async lockModuleAccess(
    manager: EntityManager,
    enrollmentId: string,
    userId: string,
    moduleId: string,
  ): Promise<ModuleAccess | null> {
    return await manager.findOne(ModuleAccess, {
      where: {
        enrollmentId,
        userId,
        moduleId,
      },
      lock: {
        mode: 'pessimistic_read',
      },
    });
  }

  // Obtener todos los accesos aprobados de una inscripción
  async findApprovedModuleAccesses(
    enrollmentId: string,
    userId: string,
  ): Promise<ModuleAccess[]> {
    return await this.dataSource.manager.find(ModuleAccess, {
      where: {
        enrollmentId,
        userId,
        status: ModuleAccessStatus.APPROVED,
      },
    });
  }

  // Obtener los módulos de un curso
  async findModulesByCourse(
    courseId: string,
  ): Promise<CourseModule[]> {
    return await this.dataSource.manager.find(CourseModule, {
      where: {
        cursoId: courseId,
      },
      order: {
        orden: 'ASC',
        id: 'ASC',
      },
    });
  }

  // Obtener únicamente los datos necesarios de las clases
  async findLessonsByModule(
    moduleId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Lesson[]> {
    return await manager.find(Lesson, {
      select: {
        id: true,
        moduloId: true,
        titulo: true,
        esPremium: true,
        orden: true,
      },
      where: {
        moduloId: moduleId,
      },
      order: {
        orden: 'ASC',
        id: 'ASC',
      },
    });
  }

  // Obtener las clases de todos los módulos de un curso
  async findLessonsByCourse(
    courseId: string,
  ): Promise<Lesson[]> {
    return await this.dataSource.manager.find(Lesson, {
      select: {
        id: true,
        moduloId: true,
        titulo: true,
        esPremium: true,
        orden: true,
      },
      where: {
        modulo: {
          cursoId: courseId,
        },
      },
      order: {
        orden: 'ASC',
        id: 'ASC',
      },
    });
  }

  // Buscar el progreso de una clase específica
  async findCompletion(
    enrollmentId: string,
    lessonId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<LessonProgress | null> {
    return await manager.findOne(LessonProgress, {
      where: {
        inscripcionId: enrollmentId,
        lessonId,
      },
    });
  }

  // Obtener todas las clases completadas de una inscripción
  async findCompletionsByEnrollment(
    enrollmentId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<LessonProgress[]> {
    return await manager.getRepository(LessonProgress).find({
      where: {
        inscripcionId: enrollmentId,
      },
      order: {
        fechaCompletada: 'ASC',
      },
    });
  }

  // Registrar una finalización sin generar duplicados
  async completeLesson(
    manager: EntityManager,
    enrollmentId: string,
    lessonId: string,
  ): Promise<LessonProgress> {
    const repository = manager.getRepository(LessonProgress);

    await repository
      .createQueryBuilder()
      .insert()
      .into(LessonProgress)
      .values({
        inscripcionId: enrollmentId,
        lessonId,
      })
      .orIgnore()
      .execute();

    return await repository.findOneOrFail({
      where: {
        inscripcionId: enrollmentId,
        lessonId,
      },
    });
  }

  // Verificar si una clase tiene progreso registrado
  async countByLesson(
    lessonId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<number> {
    return await manager.count(LessonProgress, {
      where: {
        lessonId,
      },
    });
  }

  // Verificar si una inscripción tiene progreso registrado
  async countByEnrollment(
    enrollmentId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<number> {
    return await manager.count(LessonProgress, {
      where: {
        inscripcionId: enrollmentId,
      },
    });
  }
}
