import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import type { Repository } from 'typeorm';
import { CourseEnrollment } from '../../course-enrollments/entities/course-enrollment.entity';
import { Course } from '../courses/entities/course.entity';
import { ForumService } from '../forum/forum.service';
import { LessonProgressService } from '../lesson-progress/lesson-progress.service';
import { CourseModule } from '../modules/entities/course-module.entity';

export interface ChatContext {
  userId: string;
  sources: Map<string, { title: string; url: string }>;
  suggestion?: { courseId: string; title: string };
}

const courseIdParam = {
  type: 'object',
  properties: { courseId: { type: 'string', description: 'id del curso' } },
  required: ['courseId'],
};

// Funciones que Gemini puede pedir. Ninguna modifica datos y todas usan el
// usuario autenticado: el modelo nunca elige de quién es la información.
export const CHAT_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'list_courses',
        description:
          'Cursos activos con descripción, nivel, modalidad, duración y cupos.',
      },
      {
        name: 'course_outline',
        description: 'Módulos y títulos de las clases de un curso.',
        parameters: courseIdParam,
      },
      {
        name: 'my_enrollments',
        description: 'Inscripciones del usuario y su estado.',
      },
      {
        name: 'my_progress',
        description: 'Progreso del usuario en un curso aprobado.',
        parameters: courseIdParam,
      },
      {
        name: 'search_forum',
        description:
          'Busca dudas ya resueltas en el foro de los cursos del usuario.',
        parameters: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
      },
      {
        name: 'suggest_forum_post',
        description:
          'Prepara un borrador para el foro de un curso, sin publicarlo: el usuario lo revisa y lo publica. Usala si no hay respuesta o si pide publicar.',
        parameters: {
          type: 'object',
          properties: {
            courseId: { type: 'string' },
            title: { type: 'string', description: 'título breve de la duda' },
          },
          required: ['courseId', 'title'],
        },
      },
    ],
  },
];

const normalize = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

@Injectable()
export class ChatToolsService {
  constructor(
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
    @InjectRepository(CourseModule)
    private readonly modules: Repository<CourseModule>,
    @InjectRepository(CourseEnrollment)
    private readonly enrollments: Repository<CourseEnrollment>,
    private readonly forumService: ForumService,
    private readonly progressService: LessonProgressService,
  ) {}

  async run(
    name: string,
    args: Record<string, unknown>,
    context: ChatContext,
  ): Promise<object> {
    const courseId =
      typeof args.courseId === 'string' && isUUID(args.courseId)
        ? args.courseId
        : null;
    const invalidCourse = { error: 'courseId inválido' };

    switch (name) {
      case 'list_courses':
        return this.listCourses();
      case 'my_enrollments':
        return this.myEnrollments(context.userId);
      case 'course_outline':
        return courseId ? this.outline(courseId) : invalidCourse;
      case 'my_progress':
        return courseId
          ? this.progress(courseId, context.userId)
          : invalidCourse;
      case 'search_forum':
        return this.searchForum(
          typeof args.query === 'string' ? args.query : '',
          context,
        );
      case 'suggest_forum_post': {
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        if (
          !courseId ||
          !title ||
          !(await this.forumService.canAccess(context.userId, courseId))
        ) {
          return { error: 'El usuario no puede publicar en ese curso' };
        }
        context.suggestion = { courseId, title: title.slice(0, 150) };
        return { ok: true, publicado: false };
      }
      default:
        return { error: 'Función desconocida' };
    }
  }

  private async listCourses() {
    const courses = await this.courses.find({
      where: { activo: true },
      relations: { category: true },
      order: { titulo: 'ASC' },
    });
    return {
      courses: courses.map((course) => ({
        id: course.id,
        titulo: course.titulo,
        descripcion: course.descripcion,
        categoria: course.category?.nombre,
        nivel: course.nivel,
        modalidad: course.modalidad,
        duracionHoras: course.duracionHoras,
        cuposDisponibles: course.cuposDisponibles,
      })),
    };
  }

  // Solo títulos: nunca se entrega el contenido ni los videos de las clases
  private async outline(courseId: string) {
    const course = await this.courses.findOneBy({ id: courseId, activo: true });
    if (!course) return { error: 'Curso no encontrado' };

    const modules = await this.modules.find({
      where: { cursoId: courseId },
      relations: { clases: true },
      order: { orden: 'ASC', clases: { orden: 'ASC' } },
    });
    return {
      titulo: course.titulo,
      objetivos: course.objetivos,
      requisitos: course.requisitos,
      modulos: modules.map((module) => ({
        titulo: module.titulo,
        clases: module.clases.map((lesson) => ({
          titulo: lesson.titulo,
          premium: lesson.esPremium,
        })),
      })),
    };
  }

  private async myEnrollments(userId: string) {
    const enrollments = await this.enrollments.find({
      where: { userId },
      relations: { course: true },
    });
    return {
      inscripciones: enrollments.map((enrollment) => ({
        courseId: enrollment.courseId,
        curso: enrollment.course.titulo,
        estado: enrollment.status,
        aprobacionDelCurso: enrollment.courseStatus,
        notaFinal: enrollment.finalScore,
      })),
    };
  }

  private async progress(courseId: string, userId: string) {
    try {
      return await this.progressService.getCourseProgress(courseId, userId);
    } catch {
      return { error: 'No hay progreso: la inscripción no está aprobada' };
    }
  }

  private async searchForum(query: string, context: ChatContext) {
    const words = normalize(query)
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2);
    const answers = await this.forumService.findOfficialAnswers(context.userId);

    const results = answers
      .map((answer) => {
        const text = normalize(`${answer.title} ${answer.question}`);
        return {
          answer,
          score: words.filter((word) => text.includes(word)).length,
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ answer }) => answer);

    for (const result of results) {
      context.sources.set(result.threadId, {
        title: result.title,
        url: `/cursos/${result.courseId}/foro/${result.threadId}`,
      });
    }
    return { results };
  }
}
