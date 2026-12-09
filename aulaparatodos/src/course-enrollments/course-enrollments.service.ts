import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { Repository } from 'typeorm';
import { Course } from '../modules/courses/entities/course.entity';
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
  ) {}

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

      await this.enrollmentsRepository.saveModuleAccess(newAccess);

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

    const enrollment = this.enrollmentsRepository.createEnrollment({
      userId: targetUserId,
      courseId: dto.courseId,
      status: EnrollmentStatus.PENDING,
      courseStatus: CourseApprovalStatus.IN_PROGRESS,
    });

    const savedEnrollment =
      await this.enrollmentsRepository.saveEnrollment(enrollment);

    if (modulesToRequest.length > 0) {
      const moduleAccesses = modulesToRequest.map((mod) =>
        this.enrollmentsRepository.createModuleAccess({
          enrollmentId: savedEnrollment.id,
          userId: targetUserId,
          moduleId: mod.id,
          status: ModuleAccessStatus.PENDING,
        }),
      );
      await this.enrollmentsRepository.saveModuleAccesses(moduleAccesses);
    }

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

  async findAll(filters: FilterCourseEnrollmentsDto) {
    return await this.enrollmentsRepository.findAllEnrollments(filters);
  }

  async findMyEnrollments(
    userId: string,
    filters: FilterCourseEnrollmentsDto,
  ) {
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
  ): Promise<CourseEnrollment> {
    const enrollment = await this.enrollmentsRepository.findEnrollmentById(id);

    if (!enrollment) {
      throw new NotFoundException('Inscripción no encontrada');
    }

    const previousStatus = enrollment.status;
    const wasPending = previousStatus === EnrollmentStatus.PENDING;
    enrollment.status = dto.status;
    enrollment.canceledAt =
      dto.status === EnrollmentStatus.CANCELED ? new Date() : null;

    await this.enrollmentsRepository.saveEnrollment(enrollment);

    const refreshed =
      (await this.enrollmentsRepository.findEnrollmentById(id))!;

    if (wasPending && dto.status === EnrollmentStatus.APPROVED) {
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

    const savedAccess =
      await this.enrollmentsRepository.saveModuleAccess(access);

    let sentEnrollmentConfirmation = false;
    if (
      dto.status === ModuleAccessStatus.APPROVED &&
      enrollment.status === EnrollmentStatus.PENDING
    ) {
      enrollment.status = EnrollmentStatus.APPROVED;
      await this.enrollmentsRepository.saveEnrollment(enrollment);
      sentEnrollmentConfirmation = true;
    }

    const refreshedEnrollment =
      (await this.enrollmentsRepository.findEnrollmentById(enrollment.id))!;

    if (sentEnrollmentConfirmation) {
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

  async updateCourseStatus(
    enrollmentId: string,
    dto: UpdateCourseStatusDto,
  ): Promise<CourseEnrollment> {
    const enrollment =
      await this.enrollmentsRepository.findEnrollmentById(enrollmentId);

    if (!enrollment) {
      throw new NotFoundException('Inscripción no encontrada');
    }

    const wasApproved =
      enrollment.courseStatus === CourseApprovalStatus.APPROVED;

    enrollment.courseStatus = dto.courseStatus;

    if (dto.finalScore !== undefined) {
      enrollment.finalScore = dto.finalScore;
    }

    if (dto.courseStatus === CourseApprovalStatus.APPROVED) {
      enrollment.approvedAt = enrollment.approvedAt ?? new Date();
      if (!enrollment.certificateCode) {
        enrollment.certificateCode = this.generateCertificateCode();
      }
    } else {
      enrollment.approvedAt = null;
    }

    await this.enrollmentsRepository.saveEnrollment(enrollment);

    const refreshed =
      (await this.enrollmentsRepository.findEnrollmentById(enrollment.id))!;

    if (!wasApproved && dto.courseStatus === CourseApprovalStatus.APPROVED) {
      void this.trySendCourseApprovedEmail(refreshed);
    }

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

    let shouldNotifyApproval = false;
    let isNewPendingEnrollment = false;

    if (!enrollment) {
      const initialEnrollmentStatus =
        statusToApply === ModuleAccessStatus.APPROVED
          ? EnrollmentStatus.APPROVED
          : EnrollmentStatus.PENDING;

      const created = this.enrollmentsRepository.createEnrollment({
        userId: dto.userId,
        courseId: dto.courseId,
        status: initialEnrollmentStatus,
        courseStatus: CourseApprovalStatus.IN_PROGRESS,
      });

      const saved = await this.enrollmentsRepository.saveEnrollment(created);
      enrollment = (await this.enrollmentsRepository.findEnrollmentById(
        saved.id,
      ))!;
      shouldNotifyApproval =
        initialEnrollmentStatus === EnrollmentStatus.APPROVED;
      isNewPendingEnrollment =
        initialEnrollmentStatus === EnrollmentStatus.PENDING;
    } else if (
      statusToApply === ModuleAccessStatus.APPROVED &&
      enrollment.status === EnrollmentStatus.PENDING
    ) {
      enrollment.status = EnrollmentStatus.APPROVED;
      await this.enrollmentsRepository.saveEnrollment(enrollment);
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
        await this.enrollmentsRepository.saveModuleAccess(access),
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
      finalScore: dto.finalScore,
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
    const enrollment = await this.enrollmentsRepository.findEnrollmentById(id);

    if (!enrollment) {
      throw new NotFoundException('Inscripción no encontrada');
    }

    await this.enrollmentsRepository.removeEnrollment(enrollment);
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
          courseUrl: `${baseUrl}/courses/${enrollment.course.id}`,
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
          courseUrl: `${baseUrl}/courses/${enrollment.course.id}`,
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
          courseUrl: `${baseUrl}/courses/${enrollment.course.id}`,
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
          certificateUrl: `${baseUrl}/courses/${enrollment.course.id}/certificate`,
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
