import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager, Not, Repository } from 'typeorm';
import { Course } from '../modules/courses/entities/course.entity';
import { LessonProgress } from '../modules/lesson-progress/entities/lesson-progress.entity';
import { Evaluation } from '../modules/evaluations/entities/evaluation.entity';
import { EvaluationAttemptStatus } from '../modules/evaluations/enums/evaluation-attempt-status.enum';
import { EvaluationAttempt } from '../modules/evaluations/entities/evaluation-attempt.entity';
import { CourseModule } from '../modules/modules/entities/course-module.entity';
import { NotificationsEmailService } from '../notifications-email/notifications-email.service';
import type { EnrollmentNotificationStatus } from '../notifications-email/interfaces/mail-payload.interfaces';
import { User, UserRole } from '../users/user.entity';
import { CertificatePdfService } from './certificate-pdf.service';
import { CourseEnrollmentsRepository } from './course-enrollments.repository';
import {
  CreateCourseEnrollmentDto,
  FilterCourseEnrollmentsDto,
  UpdateCourseEnrollmentDto,
  UpdateCourseStatusDto,
  UpdateModuleAccessDto,
} from './dto/course-enrollments.dto';
import {
  WebhookCourseStatusDto,
  WebhookModuleAccessDto,
} from './dto/course-enrollments-webhooks.dto';
import {
  CourseApprovalStatus,
  CourseEnrollment,
  EnrollmentStatus,
} from './entities/course-enrollment.entity';
import {
  ModuleAccess,
  ModuleAccessStatus,
} from './entities/module-access.entity';

@Injectable()
export class CourseEnrollmentsService {
  private readonly logger = new Logger(CourseEnrollmentsService.name);

  constructor(
    private readonly enrollmentsRepository: CourseEnrollmentsRepository,
    @InjectRepository(Course)
    private readonly coursesRepository: Repository<Course>,
    @InjectRepository(CourseModule)
    private readonly courseModulesRepository: Repository<CourseModule>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly notificationsEmailService: NotificationsEmailService,
    private readonly certificatePdfService: CertificatePdfService,
    private readonly configService: ConfigService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  private isClosed(status: EnrollmentStatus): boolean {
    return (
      status === EnrollmentStatus.REJECTED ||
      status === EnrollmentStatus.CANCELED
    );
  }

  // El UPDATE condicional evita que dos aprobaciones simultáneas usen el último cupo
  private async takeSeat(
    manager: EntityManager,
    courseId: string,
  ): Promise<void> {
    const result = await manager
      .createQueryBuilder()
      .update(Course)
      .set({ cuposDisponibles: () => '"cuposDisponibles" - 1' })
      .where('id = :courseId AND "cuposDisponibles" > 0', { courseId })
      .execute();

    if (!result.affected) {
      throw new ConflictException('No hay cupos disponibles para este curso');
    }
  }

  private async releaseSeat(
    manager: EntityManager,
    courseId: string,
  ): Promise<void> {
    await manager.increment(Course, { id: courseId }, 'cuposDisponibles', 1);
  }

  // Crea la inscripción pendiente, que ya reserva un cupo del curso
  private async createPendingEnrollment(
    userId: string,
    courseId: string,
    modules: CourseModule[],
  ): Promise<CourseEnrollment> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.takeSeat(manager, courseId);

        const saved = await manager.save(
          manager.create(CourseEnrollment, {
            userId,
            courseId,
            status: EnrollmentStatus.PENDING,
            courseStatus: CourseApprovalStatus.IN_PROGRESS,
          }),
        );

        if (modules.length > 0) {
          await manager.save(
            modules.map((mod) =>
              manager.create(ModuleAccess, {
                enrollmentId: saved.id,
                userId,
                moduleId: mod.id,
                status: ModuleAccessStatus.PENDING,
              }),
            ),
          );
        }

        return saved;
      });
    } catch (error) {
      // 23505: dos solicitudes simultáneas chocan contra la restricción única
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException(
          'El usuario ya se encuentra inscrito en este curso',
        );
      }
      throw error;
    }
  }

  private async lockEnrollmentOrFail(
    manager: EntityManager,
    id: string,
  ): Promise<CourseEnrollment> {
    const enrollment = await manager.findOne(CourseEnrollment, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });

    if (!enrollment) {
      throw new NotFoundException('Inscripción no encontrada');
    }

    return enrollment;
  }

  /**
   * Único camino para cambiar el estado de una inscripción: ajusta los cupos
   * y el acceso a los módulos en la misma transacción.
   * Devuelve el estado anterior.
   */
  private async changeEnrollmentStatus(
    enrollmentId: string,
    nextStatus: EnrollmentStatus,
    options: {
      approveModules: boolean;
      grantedBy: string | null;
      cancelOwnerId?: string;
      rejectClosed?: boolean;
    },
  ): Promise<EnrollmentStatus> {
    return await this.dataSource.transaction(async (manager) => {
      const enrollment = await this.lockEnrollmentOrFail(manager, enrollmentId);
      const previousStatus = enrollment.status;

      if (options.cancelOwnerId !== undefined) {
        if (enrollment.userId !== options.cancelOwnerId) {
          throw new ForbiddenException('No tienes permisos para cancelar esta inscripción');
        }
        if (previousStatus !== EnrollmentStatus.PENDING &&
            previousStatus !== EnrollmentStatus.CANCELED) {
          throw new ConflictException('Solo podés cancelar una inscripción pendiente');
        }
      }
      if (options.rejectClosed && this.isClosed(previousStatus)) {
        throw new ConflictException('La inscripción está rechazada o cancelada');
      }
      if (previousStatus === nextStatus) return previousStatus;

      const heldSeat = !this.isClosed(previousStatus);
      const holdsSeat = !this.isClosed(nextStatus);

      if (!heldSeat && holdsSeat) {
        await this.takeSeat(manager, enrollment.courseId);
      } else if (heldSeat && !holdsSeat) {
        await this.releaseSeat(manager, enrollment.courseId);
      }

      await manager.update(CourseEnrollment, enrollmentId, {
        status: nextStatus,
        canceledAt:
          nextStatus === EnrollmentStatus.CANCELED ? new Date() : null,
        canceledBy: nextStatus === EnrollmentStatus.CANCELED
          ? (options.cancelOwnerId ?? (options.grantedBy === enrollment.userId ? null : options.grantedBy)) : null,
      });

      if (nextStatus === EnrollmentStatus.APPROVED) {
        if (options.approveModules) {
          await this.approveAllModules(
            manager,
            enrollment,
            previousStatus,
            options.grantedBy,
          );
        }
      } else {
        await manager.update(
          ModuleAccess,
          { enrollmentId },
          {
            status: this.isClosed(nextStatus)
              ? ModuleAccessStatus.REJECTED
              : ModuleAccessStatus.PENDING,
            grantedBy: options.grantedBy,
            grantedAt: null,
          },
        );
      }

      return previousStatus;
    });
  }

  private async approveAllModules(
    manager: EntityManager,
    enrollment: CourseEnrollment,
    previousStatus: EnrollmentStatus,
    grantedBy: string | null,
  ): Promise<void> {
    const grant = {
      status: ModuleAccessStatus.APPROVED,
      grantedBy,
      grantedAt: new Date(),
    };

    // Desde "pending" se respetan los módulos que el administrador ya rechazó.
    // Al reactivar una inscripción cerrada se habilitan todos.
    await manager.update(
      ModuleAccess,
      {
        enrollmentId: enrollment.id,
        status: this.isClosed(previousStatus)
          ? Not(ModuleAccessStatus.APPROVED)
          : ModuleAccessStatus.PENDING,
      },
      grant,
    );

    const modules = await manager.find(CourseModule, {
      where: { cursoId: enrollment.courseId },
    });
    const existing = await manager.find(ModuleAccess, {
      where: { enrollmentId: enrollment.id },
    });
    const existingIds = new Set(existing.map((access) => access.moduleId));
    const missing = modules.filter((mod) => !existingIds.has(mod.id));

    if (missing.length > 0) {
      await manager.save(
        missing.map((mod) =>
          manager.create(ModuleAccess, {
            enrollmentId: enrollment.id,
            userId: enrollment.userId,
            moduleId: mod.id,
            ...grant,
          }),
        ),
      );
    }
  }

  private buildFullName(user: User): string {
    return [user.name, user.lastName].filter(Boolean).join(' ').trim();
  }

  private generateCertificateCode(): string {
    const year = new Date().getFullYear();
    const randomPart = randomBytes(4).toString('hex').toUpperCase();
    return `APT-${year}-${randomPart}`;
  }

  private getFrontendBaseUrl(): string {
    const raw =
      this.configService.get<string>('FRONTEND_ORIGIN') ||
      this.configService.get<string>('FRONTEND_URL') ||
      'http://localhost:3000';
    const trimmed = raw.trim();
    return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
  }

  private async getUserOrFail(userId: string): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }
    return user;
  }

  private async getCourseOrFail(
    courseId: string,
    requireActive = false,
  ): Promise<Course> {
    const course = await this.coursesRepository.findOne({
      where: { id: courseId },
    });

    if (!course) {
      throw new NotFoundException('Curso no encontrado');
    }

    if (requireActive && !course.activo) {
      throw new BadRequestException(
        'No es posible inscribirse en un curso inactivo',
      );
    }

    return course;
  }

  private async ensureModuleBelongsToCourse(
    moduleId: string,
    courseId: string,
  ): Promise<CourseModule> {
    const mod = await this.courseModulesRepository.findOne({
      where: { id: moduleId, cursoId: courseId },
    });

    if (!mod) {
      throw new NotFoundException(
        'El módulo especificado no existe o no pertenece al curso',
      );
    }

    return mod;
  }

  private ensureOwnershipOrAdmin(
    enrollment: CourseEnrollment,
    requesterUserId: string,
    requesterRole: UserRole,
  ): void {
    if (
      requesterRole !== UserRole.ADMINISTRADOR &&
      enrollment.userId !== requesterUserId
    ) {
      throw new ForbiddenException(
        'No tienes permisos para acceder a esta inscripción',
      );
    }
  }

  async create(
    dto: CreateCourseEnrollmentDto,
    requesterUserId: string,
  ): Promise<CourseEnrollment> {
    const requester = await this.getUserOrFail(requesterUserId);
    const targetUserId =
      requester.role === UserRole.ADMINISTRADOR && dto.userId
        ? dto.userId
        : requesterUserId;

    if (targetUserId !== requesterUserId) {
      await this.getUserOrFail(targetUserId);
    }
    await this.getCourseOrFail(dto.courseId, true);

    const existing =
      await this.enrollmentsRepository.findEnrollmentByUserAndCourse(
        targetUserId,
        dto.courseId,
      );

    if (existing) {
      if (existing.status === EnrollmentStatus.CANCELED &&
          existing.canceledBy === targetUserId &&
          requester.role === UserRole.ALUMNO) {
        return this.reapplyCanceledEnrollment(existing.id, targetUserId, dto);
      }
      if (this.isClosed(existing.status)) {
        throw new ConflictException(
          'La inscripción a este curso fue rechazada o cancelada. Contactá con la administración para retomarlo',
        );
      }

      if (!dto.moduleId) {
        throw new ConflictException(
          'El usuario ya se encuentra inscrito en este curso',
        );
      }

      const targetModule = await this.ensureModuleBelongsToCourse(
        dto.moduleId,
        dto.courseId,
      );

      const existingAccess =
        await this.enrollmentsRepository.findModuleAccessByUserAndModule(
          targetUserId,
          dto.moduleId,
        );

      if (existingAccess) {
        throw new ConflictException(
          'Ya existe una solicitud de acceso para este módulo',
        );
      }

      const newAccess = this.enrollmentsRepository.createModuleAccess({
        enrollmentId: existing.id,
        userId: targetUserId,
        moduleId: dto.moduleId,
        status: ModuleAccessStatus.PENDING,
      });

      await this.dataSource.transaction(async manager => {
        const locked = await this.lockEnrollmentOrFail(manager, existing.id);
        if (this.isClosed(locked.status)) {
          throw new ConflictException('La inscripción está rechazada o cancelada');
        }
        await manager.save(ModuleAccess, newAccess);
      });

      const updatedEnrollment =
        (await this.enrollmentsRepository.findEnrollmentById(existing.id))!;

      void this.trySendEnrollmentReceivedEmail(
        updatedEnrollment,
        targetModule.titulo,
      );

      return updatedEnrollment;
    }

    let modulesToRequest: CourseModule[];
    if (dto.moduleId) {
      const targetModule = await this.ensureModuleBelongsToCourse(
        dto.moduleId,
        dto.courseId,
      );
      modulesToRequest = [targetModule];
    } else {
      modulesToRequest = await this.courseModulesRepository.find({
        where: { cursoId: dto.courseId },
        order: { orden: 'ASC' },
      });
    }

    const savedEnrollment = await this.createPendingEnrollment(
      targetUserId,
      dto.courseId,
      modulesToRequest,
    );

    const createdEnrollment =
      (await this.enrollmentsRepository.findEnrollmentById(
        savedEnrollment.id,
      ))!;

    void this.trySendEnrollmentReceivedEmail(
      createdEnrollment,
      dto.moduleId ? modulesToRequest[0]?.titulo : undefined,
    );

    return createdEnrollment;
  }

  private async reapplyCanceledEnrollment(
    id: string,
    userId: string,
    dto: CreateCourseEnrollmentDto,
  ): Promise<CourseEnrollment> {
    const moduleTitle = await this.dataSource.transaction(async manager => {
      const enrollment = await this.lockEnrollmentOrFail(manager, id);
      if (enrollment.userId !== userId || enrollment.courseId !== dto.courseId ||
          enrollment.status !== EnrollmentStatus.CANCELED ||
          enrollment.canceledBy !== userId) {
        throw new ConflictException('La inscripción no puede reactivarse por el alumno');
      }
      const course = await manager.findOne(Course, {
        where: { id: enrollment.courseId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!course || !course.activo) {
        throw new BadRequestException('No es posible inscribirse en un curso inactivo');
      }
      const modules = await manager.find(CourseModule, {
        where: { cursoId: course.id, ...(dto.moduleId ? { id: dto.moduleId } : {}) },
        order: { orden: 'ASC' },
      });
      if (dto.moduleId && !modules.length) {
        throw new NotFoundException('El módulo especificado no existe o no pertenece al curso');
      }
      await this.takeSeat(manager, course.id);
      await manager.update(CourseEnrollment, id, {
        status: EnrollmentStatus.PENDING,
        canceledAt: null,
        canceledBy: null,
      });
      await manager.update(ModuleAccess, { enrollmentId: id }, {
        status: ModuleAccessStatus.REJECTED, grantedBy: null, grantedAt: null,
      });
      for (const mod of modules) {
        const access = await manager.findOne(ModuleAccess, {
          where: { enrollmentId: id, moduleId: mod.id },
        });
        if (access) {
          await manager.update(ModuleAccess, access.id, {
            status: ModuleAccessStatus.PENDING, grantedBy: null, grantedAt: null,
          });
        } else {
          await manager.save(ModuleAccess, manager.create(ModuleAccess, {
            enrollmentId: id, userId, moduleId: mod.id,
            status: ModuleAccessStatus.PENDING,
          }));
        }
      }
      return dto.moduleId ? modules[0]?.titulo : undefined;
    });
    const refreshed = await this.enrollmentsRepository.findEnrollmentById(id);
    if (!refreshed) throw new NotFoundException('Inscripción no encontrada');
    void this.trySendEnrollmentReceivedEmail(refreshed, moduleTitle);
    return refreshed;
  }

  async cancelOwnEnrollment(id: string, userId: string): Promise<CourseEnrollment> {
    const previousStatus = await this.changeEnrollmentStatus(id, EnrollmentStatus.CANCELED, {
      approveModules: false,
      grantedBy: userId,
      cancelOwnerId: userId,
    });
    const refreshed = await this.enrollmentsRepository.findEnrollmentById(id);
    if (!refreshed) throw new NotFoundException('Inscripción no encontrada');
    if (previousStatus !== EnrollmentStatus.CANCELED) {
      void this.trySendEnrollmentStatusUpdatedEmail(
        refreshed, EnrollmentStatus.CANCELED, previousStatus,
      );
    }
    return refreshed;
  }

  async findAll(filters: FilterCourseEnrollmentsDto) {
    return await this.enrollmentsRepository.findAllEnrollments(filters);
  }

  async findMyEnrollments(userId: string, filters: FilterCourseEnrollmentsDto) {
    return await this.enrollmentsRepository.findAllEnrollments({
      ...filters,
      userId,
    });
  }

  async findOne(
    id: string,
    requesterUserId: string,
  ): Promise<CourseEnrollment> {
    const requester = await this.getUserOrFail(requesterUserId);
    const enrollment = await this.enrollmentsRepository.findEnrollmentById(id);

    if (!enrollment) {
      throw new NotFoundException('Inscripción no encontrada');
    }

    this.ensureOwnershipOrAdmin(enrollment, requesterUserId, requester.role);
    return enrollment;
  }

  async updateEnrollmentStatus(
    id: string,
    dto: UpdateCourseEnrollmentDto,
    adminUserId: string | null = null,
  ): Promise<CourseEnrollment> {
    const previousStatus = await this.changeEnrollmentStatus(id, dto.status, {
      approveModules: true,
      grantedBy: adminUserId,
    });
    const refreshed =
      (await this.enrollmentsRepository.findEnrollmentById(id))!;

    if (
      previousStatus !== EnrollmentStatus.APPROVED &&
      dto.status === EnrollmentStatus.APPROVED
    ) {
      void this.trySendEnrollmentConfirmationEmail(refreshed);
    } else if (previousStatus !== dto.status) {
      void this.trySendEnrollmentStatusUpdatedEmail(
        refreshed,
        dto.status,
        previousStatus,
      );
    }

    return refreshed;
  }

  async updateModuleAccess(
    enrollmentId: string,
    moduleId: string,
    dto: UpdateModuleAccessDto,
    adminUserId: string | null = null,
  ): Promise<{ enrollment: CourseEnrollment; moduleAccess: ModuleAccess }> {
    const enrollment =
      await this.enrollmentsRepository.findEnrollmentById(enrollmentId);

    if (!enrollment) {
      throw new NotFoundException('Inscripción no encontrada');
    }

    const targetModule = await this.ensureModuleBelongsToCourse(
      moduleId,
      enrollment.courseId,
    );

    const approving = dto.status === ModuleAccessStatus.APPROVED;
    if (approving && this.isClosed(enrollment.status)) {
      throw new ConflictException(
        'La inscripción está rechazada o cancelada. Reactivala antes de habilitar módulos',
      );
    }

    // Habilitar un módulo de una inscripción pendiente también la aprueba
    const approvesEnrollment =
      approving && enrollment.status === EnrollmentStatus.PENDING;
    if (approvesEnrollment) {
      await this.changeEnrollmentStatus(
        enrollment.id,
        EnrollmentStatus.APPROVED,
        { approveModules: false, grantedBy: adminUserId, rejectClosed: true },
      );
    }

    let access =
      await this.enrollmentsRepository.findModuleAccessByUserAndModule(
        enrollment.userId,
        moduleId,
      );

    const previousAccessStatus = access?.status;

    if (!access) {
      access = this.enrollmentsRepository.createModuleAccess({
        enrollmentId: enrollment.id,
        userId: enrollment.userId,
        moduleId,
        status: dto.status,
      });
    } else {
      access.status = dto.status;
    }

    access.grantedBy = adminUserId;
    access.grantedAt =
      dto.status === ModuleAccessStatus.APPROVED ? new Date() : null;

    const savedAccess = await this.dataSource.transaction(async manager => {
      const locked = await this.lockEnrollmentOrFail(manager, enrollment.id);
      if (this.isClosed(locked.status) && dto.status !== ModuleAccessStatus.REJECTED) {
        throw new ConflictException('La inscripción está rechazada o cancelada');
      }
      if (approving && locked.status !== EnrollmentStatus.APPROVED) {
        throw new ConflictException('La inscripción ya no está aprobada');
      }
      return manager.save(ModuleAccess, access);
    });

    const refreshedEnrollment =
      (await this.enrollmentsRepository.findEnrollmentById(enrollment.id))!;

    if (approvesEnrollment) {
      void this.trySendEnrollmentConfirmationEmail(refreshedEnrollment);
    } else if (previousAccessStatus !== dto.status) {
      void this.trySendEnrollmentStatusUpdatedEmail(
        refreshedEnrollment,
        dto.status,
        previousAccessStatus,
        targetModule.titulo,
      );
    }

    return {
      enrollment: refreshedEnrollment,
      moduleAccess: savedAccess,
    };
  }

  // Se ejecuta dentro de la misma transacción que aprueba la inscripción.
  private async calculateFinalScore(
    manager: EntityManager,
    enrollment: CourseEnrollment,
  ): Promise<number> {
    const course = await manager.findOne(Course, {
      where: { id: enrollment.courseId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!course) throw new NotFoundException('Curso no encontrado');

    const evaluations = await manager.getRepository(Evaluation)
      .createQueryBuilder('evaluation')
      .innerJoin('evaluation.modulo', 'module')
      .where('module.cursoId = :courseId', { courseId: course.id })
      .andWhere('evaluation.activo = :active', { active: true })
      .getMany();

    if (!evaluations.length) {
      throw new ConflictException('El curso no tiene evaluaciones publicadas');
    }

    const results = await manager.getRepository(EvaluationAttempt)
      .createQueryBuilder('attempt')
      .select('attempt.evaluacionId', 'evaluationId')
      .addSelect('MAX(attempt.calificacion)', 'bestScore')
      .where('attempt.inscripcionId = :id', { id: enrollment.id })
      .andWhere('attempt.evaluacionId IN (:...ids)', {
        ids: evaluations.map(evaluation => evaluation.id),
      })
      .andWhere('attempt.estado IN (:...states)', {
        states: [EvaluationAttemptStatus.FINALIZADO, EvaluationAttemptStatus.EXPIRADO],
      })
      .andWhere('attempt.aprobado = :passed', { passed: true })
      .groupBy('attempt.evaluacionId')
      .getRawMany<{ evaluationId: string; bestScore: string }>();

    const scores = new Map(results.map(row => [row.evaluationId, Number(row.bestScore)]));
    const missing = evaluations.filter(evaluation => !scores.has(evaluation.id));
    if (missing.length) {
      throw new ConflictException(
        `El estudiante tiene ${missing.length} evaluación(es) publicada(s) sin aprobar`,
      );
    }
    const cents = evaluations.map(evaluation => Math.round(scores.get(evaluation.id)! * 100));
    if (cents.some(score => !Number.isSafeInteger(score) || score < 0 || score > 10000)) {
      throw new ConflictException('Existen calificaciones inválidas');
    }
    return Math.round(cents.reduce((sum, score) => sum + score, 0) / cents.length) / 100;
  }

  async updateCourseStatus(
    enrollmentId: string,
    dto: UpdateCourseStatusDto,
  ): Promise<CourseEnrollment> {
    const newlyApproved = await this.dataSource.transaction(async manager => {
      const enrollment = await this.lockEnrollmentOrFail(manager, enrollmentId);
      if (enrollment.courseStatus === CourseApprovalStatus.APPROVED) {
        if (dto.courseStatus !== CourseApprovalStatus.APPROVED) {
          throw new ConflictException('La aprobación académica del curso es definitiva');
        }
        return false;
      }

      const approving = dto.courseStatus === CourseApprovalStatus.APPROVED;
      if (approving) {
        if (enrollment.status !== EnrollmentStatus.APPROVED) {
          throw new ConflictException('Solo se puede aprobar el curso de una inscripción aprobada');
        }
        enrollment.finalScore = await this.calculateFinalScore(manager, enrollment);
        enrollment.approvedAt = new Date();
        enrollment.certificateCode = enrollment.certificateCode ?? this.generateCertificateCode();
      } else {
        enrollment.approvedAt = null;
      }
      enrollment.courseStatus = dto.courseStatus;
      await manager.save(CourseEnrollment, enrollment);
      return approving;
    });

    const refreshed = await this.enrollmentsRepository.findEnrollmentById(enrollmentId);
    if (!refreshed) throw new NotFoundException('Inscripción no encontrada');
    if (newlyApproved) void this.trySendCourseApprovedEmail(refreshed);
    return refreshed;
  }

  async handleModuleAccessWebhook(dto: WebhookModuleAccessDto): Promise<{
    received: boolean;
    statusApplied: ModuleAccessStatus;
    enrollment: CourseEnrollment;
    moduleAccesses: ModuleAccess[];
  }> {
    const statusToApply = dto.status ?? ModuleAccessStatus.PENDING;

    await this.getUserOrFail(dto.userId);
    await this.getCourseOrFail(dto.courseId, false);

    let enrollment =
      await this.enrollmentsRepository.findEnrollmentByUserAndCourse(
        dto.userId,
        dto.courseId,
      );

    const approving = statusToApply === ModuleAccessStatus.APPROVED;
    let shouldNotifyApproval = false;
    let isNewPendingEnrollment = false;

    if (!enrollment) {
      const saved = await this.createPendingEnrollment(
        dto.userId,
        dto.courseId,
        [],
      );
      enrollment = (await this.enrollmentsRepository.findEnrollmentById(
        saved.id,
      ))!;
      isNewPendingEnrollment = true;
    } else if (approving && this.isClosed(enrollment.status)) {
      throw new ConflictException('La inscripción está rechazada o cancelada');
    }

    if (approving && enrollment.status === EnrollmentStatus.PENDING) {
      await this.changeEnrollmentStatus(
        enrollment.id,
        EnrollmentStatus.APPROVED,
        { approveModules: false, grantedBy: null, rejectClosed: true },
      );
      shouldNotifyApproval = true;
    }

    let targetModules: CourseModule[];
    if (dto.moduleId) {
      const mod = await this.ensureModuleBelongsToCourse(
        dto.moduleId,
        dto.courseId,
      );
      targetModules = [mod];
    } else {
      targetModules = await this.courseModulesRepository.find({
        where: { cursoId: dto.courseId },
        order: { orden: 'ASC' },
      });
    }

    const updatedAccesses: ModuleAccess[] = [];
    const lockedEnrollmentId = enrollment.id;

    for (const mod of targetModules) {
      let access =
        await this.enrollmentsRepository.findModuleAccessByUserAndModule(
          dto.userId,
          mod.id,
        );

      if (!access) {
        access = this.enrollmentsRepository.createModuleAccess({
          enrollmentId: enrollment.id,
          userId: dto.userId,
          moduleId: mod.id,
          status: statusToApply,
        });
      } else {
        access.status = statusToApply;
      }

      access.grantedAt =
        statusToApply === ModuleAccessStatus.APPROVED ? new Date() : null;

      updatedAccesses.push(
        await this.dataSource.transaction(async manager => {
          const locked = await this.lockEnrollmentOrFail(manager, lockedEnrollmentId);
          if (this.isClosed(locked.status) && statusToApply !== ModuleAccessStatus.REJECTED) {
            throw new ConflictException('La inscripción está rechazada o cancelada');
          }
          if (approving && locked.status !== EnrollmentStatus.APPROVED) {
            throw new ConflictException('La inscripción ya no está aprobada');
          }
          return manager.save(ModuleAccess, access);
        }),
      );
    }

    const refreshed = (await this.enrollmentsRepository.findEnrollmentById(
      enrollment.id,
    ))!;

    const moduleTitle = dto.moduleId ? targetModules[0]?.titulo : undefined;
    if (shouldNotifyApproval) {
      void this.trySendEnrollmentConfirmationEmail(refreshed);
    } else if (isNewPendingEnrollment) {
      void this.trySendEnrollmentReceivedEmail(refreshed, moduleTitle);
    } else {
      void this.trySendEnrollmentStatusUpdatedEmail(
        refreshed,
        statusToApply,
        undefined,
        moduleTitle,
      );
    }

    return {
      received: true,
      statusApplied: statusToApply,
      enrollment: refreshed,
      moduleAccesses: updatedAccesses,
    };
  }

  async handleCourseStatusWebhook(dto: WebhookCourseStatusDto): Promise<{
    received: boolean;
    certificateAvailable: boolean;
    enrollment: CourseEnrollment;
  }> {
    const enrollment =
      await this.enrollmentsRepository.findEnrollmentByUserAndCourse(
        dto.userId,
        dto.courseId,
      );

    if (!enrollment) {
      throw new NotFoundException(
        'No se encontró una inscripción para el usuario y curso indicados',
      );
    }

    const updated = await this.updateCourseStatus(enrollment.id, {
      courseStatus: dto.courseStatus,
    });

    return {
      received: true,
      certificateAvailable:
        updated.courseStatus === CourseApprovalStatus.APPROVED,
      enrollment: updated,
    };
  }

  async getCertificateInfo(enrollmentId: string, requesterUserId: string) {
    const enrollment = await this.findOne(enrollmentId, requesterUserId);

    if (enrollment.courseStatus !== CourseApprovalStatus.APPROVED) {
      throw new ForbiddenException(
        'El certificado solo está disponible cuando el estudiante aprueba el curso',
      );
    }

    if (!enrollment.certificateCode) {
      enrollment.certificateCode = this.generateCertificateCode();
      enrollment.approvedAt = enrollment.approvedAt ?? new Date();
      await this.enrollmentsRepository.saveEnrollment(enrollment);
    }

    return {
      enrollmentId: enrollment.id,
      certificateCode: enrollment.certificateCode,
      studentName: this.buildFullName(enrollment.user),
      studentEmail: enrollment.user.email,
      courseId: enrollment.course.id,
      courseTitle: enrollment.course.titulo,
      courseHours: enrollment.course.duracionHoras,
      courseStatus: enrollment.courseStatus,
      finalScore:
        enrollment.finalScore !== null ? Number(enrollment.finalScore) : null,
      approvedAt: enrollment.approvedAt,
      certificateGeneratedAt: enrollment.certificateGeneratedAt,
      canDownload: true,
    };
  }

  async generateCertificatePdf(
    enrollmentId: string,
    requesterUserId: string,
  ): Promise<{
    buffer: Buffer;
    filename: string;
    certificateCode: string;
  }> {
    const enrollment = await this.findOne(enrollmentId, requesterUserId);

    if (enrollment.courseStatus !== CourseApprovalStatus.APPROVED) {
      throw new ForbiddenException(
        'No se puede generar el certificado: el estudiante aún no ha aprobado el curso',
      );
    }

    const now = new Date();
    let needsSave = false;

    if (!enrollment.certificateCode) {
      enrollment.certificateCode = this.generateCertificateCode();
      needsSave = true;
    }

    if (!enrollment.approvedAt) {
      enrollment.approvedAt = now;
      needsSave = true;
    }

    if (!enrollment.certificateGeneratedAt) {
      enrollment.certificateGeneratedAt = now;
      needsSave = true;
    }

    if (needsSave) {
      await this.enrollmentsRepository.saveEnrollment(enrollment);
    }

    const studentName = this.buildFullName(enrollment.user);
    const buffer = await this.certificatePdfService.generatePdf({
      studentName,
      courseTitle: enrollment.course.titulo,
      courseHours: enrollment.course.duracionHoras,
      approvedAt: enrollment.approvedAt,
      certificateCode: enrollment.certificateCode,
      finalScore:
        enrollment.finalScore !== null ? Number(enrollment.finalScore) : null,
    });

    const safeCourseSlug = enrollment.course.titulo
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    const filename = `certificado-${safeCourseSlug || 'curso'}-${enrollment.certificateCode}.pdf`;

    return {
      buffer,
      filename,
      certificateCode: enrollment.certificateCode,
    };
  }

  async remove(id: string): Promise<{ id: string }> {
    await this.dataSource.transaction(async (manager) => {
      const enrollment = await this.lockEnrollmentOrFail(manager, id);

      if (enrollment.courseStatus === CourseApprovalStatus.APPROVED) {
        throw new ConflictException('No se puede eliminar una inscripción con el curso aprobado');
      }

      // El bloqueo de la inscripción impide iniciar nuevos intentos mientras se elimina.
      const hasAttempts = await manager.exists(EvaluationAttempt, {
        where: { inscripcionId: enrollment.id },
      });
      if (hasAttempts) {
        throw new ConflictException(
          'No se puede eliminar una inscripción que contiene intentos de evaluación. Podés cancelarla para conservar el historial académico.',
        );
      }

      const hasProgress = await manager.exists(LessonProgress, {
        where: { inscripcionId: enrollment.id },
      });
      if (hasProgress) {
        throw new ConflictException(
          'No se puede eliminar una inscripción con progreso registrado. Podés cancelarla para conservar el historial.',
        );
      }

      if (!this.isClosed(enrollment.status)) {
        await this.releaseSeat(manager, enrollment.courseId);
      }

      try {
        await manager.delete(CourseEnrollment, id);
      } catch (error) {
        const dbError = (error as { driverError?: { code?: string; table?: string } }).driverError;
        if (dbError?.code === '23503' && dbError.table === 'evaluation_attempts') {
          throw new ConflictException(
            'No se puede eliminar una inscripción que contiene intentos de evaluación. Podés cancelarla para conservar el historial académico.',
          );
        }
        if (dbError?.code === '23503' && dbError.table === 'lesson_progress') {
          throw new ConflictException(
            'No se puede eliminar una inscripción con progreso registrado. Podés cancelarla para conservar el historial.',
          );
        }
        throw error;
      }
    });

    return { id };
  }

  private async trySendEnrollmentReceivedEmail(
    enrollment: CourseEnrollment,
    moduleTitle?: string,
  ): Promise<void> {
    if (!enrollment.user?.email || !enrollment.course?.titulo) return;

    try {
      const baseUrl = this.getFrontendBaseUrl();
      await this.notificationsEmailService.sendEnrollmentReceived(
        enrollment.user.email,
        {
          userName: this.buildFullName(enrollment.user),
          courseTitle: enrollment.course.titulo,
          status: enrollment.status,
          enrollmentDate: enrollment.enrolledAt ?? new Date(),
          courseUrl: `${baseUrl}/cursos/${enrollment.course.id}`,
          moduleTitle,
        },
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo enviar el correo de solicitud recibida (${enrollment.id}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async trySendEnrollmentStatusUpdatedEmail(
    enrollment: CourseEnrollment,
    status: EnrollmentNotificationStatus,
    previousStatus?: EnrollmentNotificationStatus,
    moduleTitle?: string,
  ): Promise<void> {
    if (!enrollment.user?.email || !enrollment.course?.titulo) return;

    try {
      const baseUrl = this.getFrontendBaseUrl();
      await this.notificationsEmailService.sendEnrollmentStatusUpdated(
        enrollment.user.email,
        {
          userName: this.buildFullName(enrollment.user),
          courseTitle: enrollment.course.titulo,
          status,
          previousStatus,
          moduleTitle,
          updatedAt: new Date(),
          courseUrl: `${baseUrl}/cursos/${enrollment.course.id}`,
        },
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo enviar el correo de actualización de estado (${enrollment.id}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async trySendEnrollmentConfirmationEmail(
    enrollment: CourseEnrollment,
  ): Promise<void> {
    if (!enrollment.user?.email || !enrollment.course?.titulo) return;

    try {
      const baseUrl = this.getFrontendBaseUrl();
      await this.notificationsEmailService.sendEnrollmentConfirmation(
        enrollment.user.email,
        {
          userName: this.buildFullName(enrollment.user),
          courseTitle: enrollment.course.titulo,
          enrollmentDate: enrollment.enrolledAt ?? new Date(),
          courseUrl: `${baseUrl}/cursos/${enrollment.course.id}`,
        },
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo enviar el correo de confirmación de inscripción (${enrollment.id}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async trySendCourseApprovedEmail(
    enrollment: CourseEnrollment,
  ): Promise<void> {
    if (!enrollment.user?.email || !enrollment.course?.titulo) return;

    try {
      const baseUrl = this.getFrontendBaseUrl();
      const studentName = this.buildFullName(enrollment.user);
      const completionDate = enrollment.approvedAt ?? new Date();
      const finalScore =
        enrollment.finalScore !== null
          ? Number(enrollment.finalScore)
          : undefined;

      let certificatePdfBase64: string | undefined;
      let certificateFileName: string | undefined;

      if (enrollment.certificateCode) {
        try {
          const pdfBuffer = await this.certificatePdfService.generatePdf({
            studentName,
            courseTitle: enrollment.course.titulo,
            courseHours: enrollment.course.duracionHoras,
            approvedAt: completionDate,
            certificateCode: enrollment.certificateCode,
            finalScore: finalScore ?? null,
          });
          certificatePdfBase64 = pdfBuffer.toString('base64');
          certificateFileName = `certificado-${enrollment.certificateCode}.pdf`;
        } catch (pdfError) {
          this.logger.warn(
            `No se pudo generar el PDF adjunto para el correo (${enrollment.id}): ${pdfError instanceof Error ? pdfError.message : String(pdfError)}`,
          );
        }
      }

      await this.notificationsEmailService.sendCourseApproved(
        enrollment.user.email,
        {
          studentName,
          courseTitle: enrollment.course.titulo,
          completionDate,
          finalScore,
          certificateCode: enrollment.certificateCode ?? undefined,
          certificateUrl: `${baseUrl}/cursos/${enrollment.course.id}/certificado`,
          certificatePdfBase64,
          certificateFileName,
        },
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo enviar el correo de aprobación de curso (${enrollment.id}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}