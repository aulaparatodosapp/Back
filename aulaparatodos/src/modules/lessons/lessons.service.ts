import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { ModulesService } from '../modules/modules.service';
import { LessonsRepository } from './lessons.repository';
import { PremiumAccessService } from '../../donations/premium-access.service';

import {
  CreateLessonDto,
  UpdateLessonDto,
  PublicLessonDto,
} from './dto/lessons.dto';

import { Lesson } from './entities/lesson.entity';

@Injectable()
export class LessonsService {
  constructor(
    private readonly lessonsRepository: LessonsRepository,
    private readonly modulesService: ModulesService,
    private readonly premiumAccessService: PremiumAccessService,
  ) {}

  async create(
    moduleId: string,
    createLessonDto: CreateLessonDto,
  ): Promise<Lesson> {
    const courseModule =
      await this.modulesService.findOneAdmin(moduleId);

    return await this.lessonsRepository.create({
      ...createLessonDto,
      esPremium: createLessonDto.esPremium ?? false,
      moduloId: courseModule.id,
      modulo: courseModule,
    });
  }

  // Listado público del temario de un módulo
  async findPublicByModule(
    moduleId: string,
  ): Promise<PublicLessonDto[]> {
    await this.modulesService.findOne(moduleId);

    return await this.lessonsRepository.findPublicByModule(
      moduleId,
    );
  }

  // Listado para alumnos (el guard ya verificó el acceso al módulo)
  async findByModule(moduleId: string, userId: string) {
    await this.modulesService.findOne(moduleId);

    const lessons =
      await this.lessonsRepository.findByModule(moduleId);
    const hasPremium =
      await this.premiumAccessService.hasPremiumAccess(userId);

    return lessons.map((lesson) =>
      this.toStudentLesson(lesson, hasPremium),
    );
  }

  // Listado administrativo
  async findByModuleAdmin(
    moduleId: string,
  ): Promise<Lesson[]> {
    await this.modulesService.findOneAdmin(moduleId);

    return await this.lessonsRepository.findByModule(
      moduleId,
    );
  }

  // Detalle para alumnos
  async findOne(id: string, userId: string) {
    const lesson =
      await this.lessonsRepository.findOne(id);

    if (!lesson || !lesson.modulo.curso.activo) {
      throw new NotFoundException(
        'Clase no encontrada',
      );
    }

    const hasPremium =
      await this.premiumAccessService.hasPremiumAccess(userId);

    if (lesson.esPremium && !hasPremium) {
      throw new ForbiddenException(
        'Esta clase es premium. Hacé una donación para desbloquearla',
      );
    }

    return this.toStudentLesson(lesson, hasPremium);
  }

  // Detalle administrativo
  async findOneAdmin(id: string): Promise<Lesson> {
    const lesson =
      await this.lessonsRepository.findOne(id);

    if (!lesson) {
      throw new NotFoundException(
        'Clase no encontrada',
      );
    }

    return lesson;
  }

  async update(
    id: string,
    updateLessonDto: UpdateLessonDto,
  ): Promise<Lesson> {
    const lesson = await this.findOneAdmin(id);

    return await this.lessonsRepository.update(
      lesson,
      updateLessonDto,
    );
  }

  async remove(id: string): Promise<{ id: string }> {
    const lesson = await this.findOneAdmin(id);

    await this.lessonsRepository.remove(lesson);

    return { id };
  }

  // contenido y videoUrl solo viajan si la clase no está bloqueada
  private toStudentLesson(lesson: Lesson, hasPremium: boolean) {
    const bloqueada = lesson.esPremium && !hasPremium;

    return {
      id: lesson.id,
      moduloId: lesson.moduloId,
      titulo: lesson.titulo,
      descripcion: lesson.descripcion,
      esPremium: lesson.esPremium,
      orden: lesson.orden,
      bloqueada,
      ...(bloqueada
        ? {}
        : { contenido: lesson.contenido, videoUrl: lesson.videoUrl }),
    };
  }
}
