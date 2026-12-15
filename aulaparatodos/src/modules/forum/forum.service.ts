import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In } from 'typeorm';
import type { Repository, SelectQueryBuilder } from 'typeorm';
import {
  CourseEnrollment,
  EnrollmentStatus,
} from '../../course-enrollments/entities/course-enrollment.entity';
import { NotificationsEmailService } from '../../notifications-email/notifications-email.service';
import { User, UserRole } from '../../users/user.entity';
import { Course } from '../courses/entities/course.entity';
import { Lesson } from '../lessons/entities/lesson.entity';
import type {
  CreateReplyDto,
  CreateThreadDto,
  ListAdminThreadsDto,
} from './dto/forum.dto';
import { ForumReply } from './entities/forum-reply.entity';
import { ForumThread } from './entities/forum-thread.entity';

const OFFICIAL = `EXISTS (SELECT 1 FROM forum_replies r WHERE r."threadId" = thread.id AND r.official AND NOT r.hidden)`;
const ANSWERED = `EXISTS (SELECT 1 FROM forum_replies r WHERE r."threadId" = thread.id AND NOT r.hidden)`;

type ReplyCount = { total: number; official: boolean };

@Injectable()
export class ForumService {
  constructor(
    @InjectRepository(ForumThread)
    private readonly threads: Repository<ForumThread>,
    @InjectRepository(ForumReply)
    private readonly replies: Repository<ForumReply>,
    @InjectRepository(CourseEnrollment)
    private readonly enrollments: Repository<CourseEnrollment>,
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
    @InjectRepository(Lesson)
    private readonly lessons: Repository<Lesson>,
    @InjectRepository(User)
    private readonly users: Repository<User>,
    private readonly notifications: NotificationsEmailService,
  ) {}

  /** Entran al foro los administradores y los alumnos con inscripción aprobada. */
  private async requireAccess(userId: string, courseId: string) {
    const user = await this.users.findOneBy({ id: userId });
    if (!user) throw new ForbiddenException('No tienes acceso a este foro');

    const course = await this.courses.findOneBy({ id: courseId });
    if (!course) throw new NotFoundException('Curso no encontrado');

    const isAdmin = user.role === UserRole.ADMINISTRADOR;
    if (!isAdmin) {
      const approved = await this.enrollments.existsBy({
        userId,
        courseId,
        status: EnrollmentStatus.APPROVED,
      });
      if (!approved) {
        throw new ForbiddenException(
          'El foro es solo para alumnos con la inscripción aprobada',
        );
      }
    }

    return { user, course, isAdmin };
  }

  async canAccess(userId: string, courseId: string) {
    return this.requireAccess(userId, courseId).then(
      () => true,
      () => false,
    );
  }

  private async findThread(id: string) {
    const thread = await this.threads.findOne({
      where: { id },
      relations: { author: true, lesson: true },
    });
    if (!thread) throw new NotFoundException('Hilo no encontrado');
    return thread;
  }

  // Nunca se expone el correo ni el apellido completo de quien publica
  private author(user: User) {
    const initial = user.lastName?.trim().charAt(0);
    return {
      id: user.id,
      name: initial ? `${user.name} ${initial}.` : user.name,
      isStaff: user.role === UserRole.ADMINISTRADOR,
    };
  }

  private summary(thread: ForumThread, counts: Map<string, ReplyCount>) {
    const count = counts.get(thread.id);
    return {
      id: thread.id,
      courseId: thread.courseId,
      courseTitle: thread.course?.titulo,
      lessonId: thread.lessonId,
      lessonTitle: thread.lesson?.titulo ?? null,
      title: thread.title,
      author: this.author(thread.author),
      pinned: thread.pinned,
      closed: thread.closed,
      hidden: thread.hidden,
      resolved: count?.official ?? false,
      replyCount: count?.total ?? 0,
      createdAt: thread.createdAt,
      lastActivityAt: thread.lastActivityAt,
    };
  }

  private async replyCounts(threadIds: string[]) {
    const counts = new Map<string, ReplyCount>();
    if (!threadIds.length) return counts;

    const replies = await this.replies.find({
      select: { id: true, threadId: true, official: true },
      where: { threadId: In(threadIds), hidden: false },
    });

    for (const reply of replies) {
      const count = counts.get(reply.threadId) ?? { total: 0, official: false };
      count.total += 1;
      count.official ||= reply.official;
      counts.set(reply.threadId, count);
    }
    return counts;
  }

  private applyFilters(
    query: SelectQueryBuilder<ForumThread>,
    filters: ListAdminThreadsDto,
    isAdmin: boolean,
  ) {
    if (filters.filter === 'hidden') {
      if (!isAdmin) throw new ForbiddenException('Filtro no permitido');
      // Incluye los hilos que tienen alguna respuesta oculta
      query.andWhere(
        `(thread.hidden OR EXISTS (SELECT 1 FROM forum_replies r WHERE r."threadId" = thread.id AND r.hidden))`,
      );
    } else if (!isAdmin) {
      query.andWhere('thread.hidden = false');
    }

    if (filters.filter === 'open') query.andWhere(`NOT ${OFFICIAL}`);
    if (filters.filter === 'resolved') query.andWhere(OFFICIAL);
    if (filters.filter === 'unanswered') query.andWhere(`NOT ${ANSWERED}`);

    if (filters.courseId) {
      query.andWhere('thread.courseId = :courseId', {
        courseId: filters.courseId,
      });
    }
    if (filters.lessonId) {
      query.andWhere('thread.lessonId = :lessonId', {
        lessonId: filters.lessonId,
      });
    }

    const term = filters.search?.trim();
    if (term) {
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      query.andWhere(
        new Brackets((where) => {
          where
            .where('thread.title ILIKE :pattern', { pattern })
            .orWhere('thread.body ILIKE :pattern', { pattern });
        }),
      );
    }
  }

  private async paginate(
    filters: ListAdminThreadsDto,
    isAdmin: boolean,
    pinnedFirst: boolean,
  ) {
    const { page, limit } = filters;
    const query = this.threads
      .createQueryBuilder('thread')
      .leftJoinAndSelect('thread.author', 'author')
      .leftJoinAndSelect('thread.lesson', 'lesson')
      .leftJoinAndSelect('thread.course', 'course');

    this.applyFilters(query, filters, isAdmin);

    if (pinnedFirst) query.addOrderBy('thread.pinned', 'DESC');
    query
      .addOrderBy('thread.lastActivityAt', 'DESC')
      .addOrderBy('thread.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    const [threads, total] = await query.getManyAndCount();
    const counts = await this.replyCounts(threads.map((thread) => thread.id));

    return {
      data: threads.map((thread) => this.summary(thread, counts)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async listCourseThreads(
    userId: string,
    courseId: string,
    filters: ListAdminThreadsDto,
  ) {
    const { course, isAdmin } = await this.requireAccess(userId, courseId);
    const result = await this.paginate({ ...filters, courseId }, isAdmin, true);
    const lessons = await this.lessons.find({
      select: { id: true, titulo: true },
      where: { modulo: { cursoId: courseId } },
      order: { modulo: { orden: 'ASC' }, orden: 'ASC' },
    });

    return {
      ...result,
      course: { id: course.id, title: course.titulo },
      lessons: lessons.map(({ id, titulo }) => ({ id, title: titulo })),
    };
  }

  /** Feed del panel: todos los cursos, ordenado solo por actividad. */
  listAllThreads(filters: ListAdminThreadsDto) {
    return this.paginate(filters, true, false);
  }

  async getThread(userId: string, threadId: string) {
    const thread = await this.findThread(threadId);
    const { course, isAdmin } = await this.requireAccess(
      userId,
      thread.courseId,
    );
    if (thread.hidden && !isAdmin) {
      throw new NotFoundException('Hilo no encontrado');
    }

    const replies = await this.replies.find({
      where: { threadId, ...(isAdmin ? {} : { hidden: false }) },
      relations: { author: true },
      order: { official: 'DESC', createdAt: 'ASC' },
    });

    thread.course = course;

    return {
      ...this.summary(thread, await this.replyCounts([threadId])),
      body: thread.body,
      replies: replies.map((reply) => ({
        id: reply.id,
        body: reply.body,
        official: reply.official,
        hidden: reply.hidden,
        createdAt: reply.createdAt,
        author: this.author(reply.author),
      })),
    };
  }

  async createThread(userId: string, courseId: string, dto: CreateThreadDto) {
    await this.requireAccess(userId, courseId);

    if (dto.lessonId) {
      const belongs = await this.lessons.existsBy({
        id: dto.lessonId,
        modulo: { cursoId: courseId },
      });
      if (!belongs) {
        throw new BadRequestException('La clase no pertenece a este curso');
      }
    }

    const thread = await this.threads.save(
      this.threads.create({
        courseId,
        authorId: userId,
        lessonId: dto.lessonId ?? null,
        title: dto.title,
        body: dto.body,
      }),
    );

    return this.getThread(userId, thread.id);
  }

  async createReply(userId: string, threadId: string, dto: CreateReplyDto) {
    const thread = await this.findThread(threadId);
    const { user, course, isAdmin } = await this.requireAccess(
      userId,
      thread.courseId,
    );

    if (thread.hidden && !isAdmin) {
      throw new NotFoundException('Hilo no encontrado');
    }
    if (thread.closed && !isAdmin) {
      throw new ConflictException('El hilo está cerrado');
    }

    await this.replies.save(
      this.replies.create({ threadId, authorId: userId, body: dto.body }),
    );
    await this.threads.update(threadId, { lastActivityAt: () => 'now()' });

    if (thread.authorId !== userId && !thread.hidden) {
      // El aviso no debe demorar ni romper la publicación
      void this.notifications
        .sendForumReply(thread.author.email, {
          userName: thread.author.name,
          replierName: this.author(user).name,
          courseTitle: course.titulo,
          threadTitle: thread.title,
          path: `/cursos/${thread.courseId}/foro/${thread.id}`,
        })
        .catch(() => undefined);
    }

    return this.getThread(userId, threadId);
  }

  // --- Moderación (el controlador la limita a administradores) ---

  async updateThread(
    threadId: string,
    changes: Partial<Pick<ForumThread, 'pinned' | 'closed' | 'hidden'>>,
  ) {
    const result = await this.threads.update(threadId, changes);
    if (!result.affected) throw new NotFoundException('Hilo no encontrado');
    return { id: threadId, ...changes };
  }

  async deleteThread(threadId: string) {
    const result = await this.threads.delete(threadId);
    if (!result.affected) throw new NotFoundException('Hilo no encontrado');
    return { id: threadId };
  }

  private async findReply(replyId: string) {
    const reply = await this.replies.findOneBy({ id: replyId });
    if (!reply) throw new NotFoundException('Respuesta no encontrada');
    return reply;
  }

  async setOfficial(replyId: string, official: boolean) {
    const reply = await this.findReply(replyId);
    await this.replies.manager.transaction(async (manager) => {
      if (official) {
        await manager.update(
          ForumReply,
          { threadId: reply.threadId },
          { official: false },
        );
      }
      await manager.update(ForumReply, replyId, { official });
    });
    return { id: replyId, official };
  }

  async setReplyHidden(replyId: string, hidden: boolean) {
    await this.findReply(replyId);
    await this.replies.update(replyId, { hidden });
    return { id: replyId, hidden };
  }

  async deleteReply(replyId: string) {
    await this.findReply(replyId);
    await this.replies.delete(replyId);
    return { id: replyId };
  }

  /** Respuestas oficiales de los cursos a los que el usuario tiene acceso. */
  async findOfficialAnswers(userId: string) {
    const user = await this.users.findOneBy({ id: userId });
    if (!user) return [];

    const query = this.replies
      .createQueryBuilder('reply')
      .innerJoinAndSelect('reply.thread', 'thread')
      .where('reply.official = true')
      .andWhere('reply.hidden = false')
      .andWhere('thread.hidden = false')
      .orderBy('reply.createdAt', 'DESC')
      .take(200);

    if (user.role !== UserRole.ADMINISTRADOR) {
      query.andWhere(
        `EXISTS (SELECT 1 FROM course_enrollments e WHERE e."courseId" = thread."courseId" AND e."userId" = :userId AND e.status = :status)`,
        { userId, status: EnrollmentStatus.APPROVED },
      );
    }

    const replies = await query.getMany();
    return replies.map((reply) => ({
      threadId: reply.thread.id,
      courseId: reply.thread.courseId,
      title: reply.thread.title,
      question: reply.thread.body,
      answer: reply.body,
    }));
  }
}
