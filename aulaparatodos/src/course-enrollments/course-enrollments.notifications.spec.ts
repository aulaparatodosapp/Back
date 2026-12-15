import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import { Course } from '../modules/courses/entities/course.entity';
import { CourseModule } from '../modules/modules/entities/course-module.entity';
import { NotificationsEmailService } from '../notifications-email/notifications-email.service';
import { User } from '../users/user.entity';
import type { CertificatePdfService } from './certificate-pdf.service';
import { CourseEnrollmentsService } from './course-enrollments.service';
import type { CourseEnrollmentsRepository } from './course-enrollments.repository';
import {
  CourseEnrollment,
  EnrollmentStatus,
} from './entities/course-enrollment.entity';
import {
  ModuleAccess,
  ModuleAccessStatus,
} from './entities/module-access.entity';

describe('Correo de aprobación y rechazo de solicitudes', () => {
  let service: CourseEnrollmentsService;
  let enrollment: CourseEnrollment;
  let access: ModuleAccess;
  let seats: number;
  let rejectWrite: boolean;
  let request: jest.Spied<typeof globalThis.fetch>;
  const course = Object.assign(new Course(), {
    id: 'course',
    titulo: 'Informática',
    activo: true,
  });
  const module = Object.assign(new CourseModule(), {
    id: 'module',
    cursoId: 'course',
    titulo: 'Introducción',
  });

  beforeEach(() => {
    seats = 2;
    rejectWrite = false;
    enrollment = Object.assign(new CourseEnrollment(), {
      id: 'enrollment',
      userId: 'student',
      courseId: 'course',
      status: EnrollmentStatus.PENDING,
      user: Object.assign(new User(), {
        id: 'student',
        name: 'Ana',
        lastName: 'Prueba',
        email: 'student@example.invalid',
      }),
      course,
      enrolledAt: new Date('2026-12-14T12:00:00Z'),
    });
    access = Object.assign(new ModuleAccess(), {
      id: 'access',
      enrollmentId: enrollment.id,
      userId: enrollment.userId,
      moduleId: module.id,
      status: ModuleAccessStatus.PENDING,
    });
    const manager = {
      findOne: () => Promise.resolve(enrollment),
      update: (entity: unknown, _criteria: unknown, changes: object) => {
        if (rejectWrite)
          return Promise.reject(new Error('Fallo simulado de escritura'));
        Object.assign(
          entity === CourseEnrollment ? enrollment : access,
          changes,
        );
        return Promise.resolve({ affected: 1 });
      },
      find: (entity: unknown) =>
        Promise.resolve(entity === CourseModule ? [module] : [access]),
      save: (_entity: unknown, saved: ModuleAccess) => {
        if (rejectWrite)
          return Promise.reject(new Error('Fallo simulado de escritura'));
        return Promise.resolve(saved);
      },
      increment: () => {
        seats += 1;
        return Promise.resolve({ affected: 1 });
      },
    } as unknown as EntityManager;
    const dataSource = {
      transaction: async (
        task: (manager: EntityManager) => Promise<unknown>,
      ) => {
        const previousEnrollment = { ...enrollment };
        const previousAccess = { ...access };
        const previousSeats = seats;
        try {
          return await task(manager);
        } catch (error) {
          Object.assign(enrollment, previousEnrollment);
          Object.assign(access, previousAccess);
          seats = previousSeats;
          throw error;
        }
      },
    } as unknown as DataSource;
    const repository = {
      findEnrollmentById: () => Promise.resolve(enrollment),
      findModuleAccessByUserAndModule: () => Promise.resolve(access),
      saveModuleAccess: (saved: ModuleAccess) => Promise.resolve(saved),
    } as unknown as CourseEnrollmentsRepository;
    const modules = {
      findOne: () => Promise.resolve(module),
    } as unknown as Repository<CourseModule>;
    const settings = new ConfigService({
      FRONTEND_ORIGIN: 'https://frontend.example.invalid',
      BREVO_API_KEY: 'fake-key',
      BREVO_SENDER_EMAIL: 'sender@example.invalid',
    });
    request = jest.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ messageId: 'simulated-email' }), {
          status: 201,
        }),
      ),
    );
    service = new CourseEnrollmentsService(
      repository,
      {} as Repository<Course>,
      modules,
      {} as Repository<User>,
      new NotificationsEmailService(settings),
      {} as CertificatePdfService,
      settings,
      dataSource,
    );
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    jest.restoreAllMocks();
  });

  function sentEmail(): {
    to: Array<{ email: string }>;
    subject: string;
    htmlContent: string;
  } {
    const body = request.mock.calls[0]?.[1]?.body;
    if (typeof body !== 'string')
      throw new Error('No se envió el correo esperado');
    return JSON.parse(body) as {
      to: Array<{ email: string }>;
      subject: string;
      htmlContent: string;
    };
  }

  it('confirma inmediatamente la aprobación al alumno y conserva el cupo reservado', async () => {
    await service.updateEnrollmentStatus(
      enrollment.id,
      { status: EnrollmentStatus.APPROVED },
      'admin',
    );
    expect(enrollment.status).toBe(EnrollmentStatus.APPROVED);
    expect(access.status).toBe(ModuleAccessStatus.APPROVED);
    expect(seats).toBe(2);
    expect(request).toHaveBeenCalledTimes(1);
    expect(sentEmail()).toMatchObject({
      to: [{ email: 'student@example.invalid', name: 'Ana Prueba' }],
    });
    expect(sentEmail().subject).toContain('Inscripción confirmada');
    expect(sentEmail().htmlContent).toContain(course.titulo);
    expect(sentEmail().htmlContent).toContain(
      'https://frontend.example.invalid/cursos/course',
    );
  });

  it('notifica el rechazo solo al solicitante y libera el cupo', async () => {
    await service.updateEnrollmentStatus(
      enrollment.id,
      { status: EnrollmentStatus.REJECTED },
      'admin',
    );
    expect(enrollment.status).toBe(EnrollmentStatus.REJECTED);
    expect(access.status).toBe(ModuleAccessStatus.REJECTED);
    expect(seats).toBe(3);
    expect(request).toHaveBeenCalledTimes(1);
    expect(sentEmail().to).toEqual([
      { email: 'student@example.invalid', name: 'Ana Prueba' },
    ]);
    expect(sentEmail().htmlContent).toMatch(/rechazad/i);
    expect(sentEmail().htmlContent).toContain('tu solicitud no fue aprobada');
  });

  it.each([EnrollmentStatus.APPROVED, EnrollmentStatus.REJECTED])(
    'no duplica el correo ni los cambios de cupos al repetir %s',
    async (status) => {
      await service.updateEnrollmentStatus(enrollment.id, { status }, 'admin');
      await service.updateEnrollmentStatus(enrollment.id, { status }, 'admin');
      expect(request).toHaveBeenCalledTimes(1);
      expect(seats).toBe(status === EnrollmentStatus.APPROVED ? 2 : 3);
    },
  );

  it('también confirma la inscripción cuando aprobar un módulo aprueba una solicitud pendiente', async () => {
    await service.updateModuleAccess(
      enrollment.id,
      module.id,
      { status: ModuleAccessStatus.APPROVED },
      'admin',
    );
    expect(enrollment.status).toBe(EnrollmentStatus.APPROVED);
    expect(request).toHaveBeenCalledTimes(1);
    expect(sentEmail().subject).toContain('Inscripción confirmada');
  });

  it('no anuncia un rechazo que no pudo guardarse', async () => {
    rejectWrite = true;
    await expect(
      service.updateEnrollmentStatus(
        enrollment.id,
        { status: EnrollmentStatus.REJECTED },
        'admin',
      ),
    ).rejects.toThrow('Fallo simulado de escritura');
    expect(enrollment.status).toBe(EnrollmentStatus.PENDING);
    expect(seats).toBe(2);
    expect(request).not.toHaveBeenCalled();
  });
});
