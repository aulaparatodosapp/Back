import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import type { EntityManager, QueryRunner } from 'typeorm';
import { CourseNotificationsService } from './course-notifications.service';
import type { CourseNotificationsRepository } from './course-notifications.repository';
import { CourseNotificationDelivery } from './entities/course-notification-delivery.entity';
import type { NotificationsEmailService } from '../notifications-email.service';

describe('Procesamiento de avisos pendientes', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
  const manager = {} as EntityManager;
  const runner = { manager } as QueryRunner;
  let pending: CourseNotificationDelivery[];
  let service: CourseNotificationsService;
  let settings: ConfigService;
  const send = jest.fn<NotificationsEmailService['sendCourseUpdate']>();
  const recipient = jest.fn<CourseNotificationsRepository['findRecipient']>();
  const collect = jest.fn<CourseNotificationsRepository['collectChanges']>();
  const invitations =
    jest.fn<CourseNotificationsRepository['queueDonationInvitations']>();
  const findPending = jest.fn<CourseNotificationsRepository['findPending']>();
  const save = jest.fn<CourseNotificationsRepository['saveDelivery']>();
  const exclusive = jest.fn((task: (runner: QueryRunner) => Promise<void>) =>
    task(runner),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    pending = [
      Object.assign(new CourseNotificationDelivery(), {
        id: 'delivery-id',
        userId: 'student',
        eventKey: 'event',
        kind: 'course_published',
        data: { courseId: 'course', courseTitle: 'Informática' },
        status: 'pending',
        attempts: 0,
        nextAttemptAt: new Date(),
      }),
    ];
    settings = new ConfigService({
      COURSE_NOTIFICATIONS_ENABLED: 'true',
      DONATION_INVITATIONS_ENABLED: 'false',
      BREVO_API_KEY: 'fake-key',
      BREVO_SENDER_EMAIL: 'sender@example.invalid',
    });
    recipient.mockResolvedValue({
      email: 'student@example.invalid',
      name: 'Alumno',
    });
    collect.mockResolvedValue(0);
    invitations.mockResolvedValue(0);
    findPending.mockResolvedValue(pending);
    save.mockImplementation((_, delivery) => Promise.resolve(delivery));
    send.mockResolvedValue({ messageId: 'brevo-id' });
    service = new CourseNotificationsService(
      settings,
      {
        runExclusive: exclusive,
        collectChanges: collect,
        queueDonationInvitations: invitations,
        findPending,
        findRecipient: recipient,
        saveDelivery: save,
      } as unknown as CourseNotificationsRepository,
      {
        sendCourseUpdate: send,
      } as unknown as NotificationsEmailService,
    );
  });

  it('envía al destinatario vigente y registra la aceptación de Brevo', async () => {
    await service.processNotifications();
    expect(send).toHaveBeenCalledWith(
      'student@example.invalid',
      expect.objectContaining({ kind: 'course_published', userName: 'Alumno' }),
      'delivery-id',
    );
    expect(pending[0]).toMatchObject({
      status: 'sent',
      attempts: 1,
      messageId: 'brevo-id',
    });
    expect(pending[0].sentAt).toBeInstanceOf(Date);
  });

  it('el proceso de cada minuto despacha solo recordatorios sin volver a revisar todo el catálogo', async () => {
    await service.processReminders();
    expect(collect).not.toHaveBeenCalled();
    expect(findPending).toHaveBeenCalledWith(
      manager,
      expect.any(Date),
      50,
      true,
    );
  });

  it('registra invitaciones en los minutos pares cuando la opción está habilitada', async () => {
    jest.spyOn(settings, 'get').mockImplementation(
      (key: string) =>
        ({
          COURSE_NOTIFICATIONS_ENABLED: 'true',
          DONATION_INVITATIONS_ENABLED: 'true',
          BREVO_API_KEY: 'fake-key',
          BREVO_SENDER_EMAIL: 'sender@example.invalid',
        })[key],
    );
    jest.spyOn(Date.prototype, 'getUTCMinutes').mockReturnValue(2);
    await service.processReminders();
    expect(invitations).toHaveBeenCalledWith(runner, expect.any(Date));
    expect(collect).not.toHaveBeenCalled();
  });

  it('no genera invitaciones en minutos impares', async () => {
    jest.spyOn(settings, 'get').mockImplementation(
      (key: string) =>
        ({
          COURSE_NOTIFICATIONS_ENABLED: 'true',
          DONATION_INVITATIONS_ENABLED: 'true',
          BREVO_API_KEY: 'fake-key',
          BREVO_SENDER_EMAIL: 'sender@example.invalid',
        })[key],
    );
    jest.spyOn(Date.prototype, 'getUTCMinutes').mockReturnValue(3);
    await service.processReminders();
    expect(invitations).not.toHaveBeenCalled();
  });

  it('permite apagar las invitaciones sin apagar los avisos académicos', async () => {
    pending[0].kind = 'donation_invitation';
    await service.processNotifications();
    expect(invitations).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(pending[0].status).toBe('canceled');
  });

  it.each([
    ['2026-12-15T02:24:00.000Z', false],
    ['2026-12-18T22:58:00.000Z', false],
    ['2026-12-18T22:59:59.999Z', false],
    ['2026-12-18T23:00:00.000Z', true],
    ['2026-12-18T23:02:00.000Z', true],
  ])(
    'respeta la pausa hasta las 20:00 de Argentina (%s)',
    async (date, enabled) => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(date));
      jest.spyOn(settings, 'get').mockImplementation(
        (key: string) =>
          ({
            COURSE_NOTIFICATIONS_ENABLED: 'true',
            DONATION_INVITATIONS_ENABLED: 'true',
            DONATION_INVITATIONS_PAUSED_UNTIL: '2026-12-18T20:00:00-03:00',
            BREVO_API_KEY: 'fake-key',
            BREVO_SENDER_EMAIL: 'sender@example.invalid',
          })[key],
      );
      pending[0].kind = 'donation_invitation';

      await service.processReminders();

      expect(invitations).toHaveBeenCalledTimes(enabled ? 1 : 0);
      expect(send).toHaveBeenCalledTimes(enabled ? 1 : 0);
      expect(pending[0].status).toBe(enabled ? 'sent' : 'canceled');
      expect(pending[0].attempts).toBe(enabled ? 1 : 0);
    },
  );

  it('mantiene los avisos académicos activos durante la pausa de invitaciones', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-15T02:24:00.000Z'));
    jest.spyOn(settings, 'get').mockImplementation(
      (key: string) =>
        ({
          COURSE_NOTIFICATIONS_ENABLED: 'true',
          DONATION_INVITATIONS_ENABLED: 'true',
          DONATION_INVITATIONS_PAUSED_UNTIL: '2026-12-18T20:00:00-03:00',
          BREVO_API_KEY: 'fake-key',
          BREVO_SENDER_EMAIL: 'sender@example.invalid',
        })[key],
    );

    await service.processNotifications();

    expect(invitations).not.toHaveBeenCalled();
    expect(collect).toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      'student@example.invalid',
      expect.objectContaining({ kind: 'course_published' }),
      'delivery-id',
    );
  });

  it('no envía invitaciones si la fecha de fin de pausa es inválida', async () => {
    jest.spyOn(settings, 'get').mockImplementation(
      (key: string) =>
        ({
          COURSE_NOTIFICATIONS_ENABLED: 'true',
          DONATION_INVITATIONS_ENABLED: 'true',
          DONATION_INVITATIONS_PAUSED_UNTIL: 'fecha-inválida',
          BREVO_API_KEY: 'fake-key',
          BREVO_SENDER_EMAIL: 'sender@example.invalid',
        })[key],
    );
    pending[0].kind = 'donation_invitation';

    await service.processNotifications();

    expect(invitations).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(pending[0].status).toBe('canceled');
  });

  it.each([0, 1, 5, 30, 31])(
    'mantiene novedades cada cinco minutos y recordatorios cada minuto (%s)',
    async (minute) => {
      jest.spyOn(Date.prototype, 'getUTCMinutes').mockReturnValue(minute);
      const updates = jest
        .spyOn(service, 'processNotifications')
        .mockResolvedValue();
      const reminders = jest
        .spyOn(service, 'processReminders')
        .mockResolvedValue();
      await service.processScheduledNotifications();
      expect(updates).toHaveBeenCalledTimes(minute % 5 === 0 ? 1 : 0);
      expect(reminders).toHaveBeenCalledTimes(minute % 5 === 0 ? 0 : 1);
    },
  );

  it('cancela sin enviar si se revocó la inscripción, cambió el rol o el contenido dejó de estar disponible', async () => {
    recipient.mockResolvedValue(null);
    await service.processNotifications();
    expect(send).not.toHaveBeenCalled();
    expect(pending[0].status).toBe('canceled');
  });

  it('mantiene pendiente un error de Brevo y programa un reintento posterior', async () => {
    send.mockResolvedValue(null);
    const before = Date.now();
    await service.processNotifications();
    expect(pending[0]).toMatchObject({ status: 'pending', attempts: 1 });
    expect(pending[0].nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
      before + 5 * 60_000,
    );
  });

  it('limita los reintentos fallidos y conserva el registro para revisión', async () => {
    pending[0].attempts = 4;
    send.mockResolvedValue(null);
    await service.processNotifications();
    expect(pending[0]).toMatchObject({ status: 'failed', attempts: 5 });
  });

  it('no envía nuevamente un registro que ya agotó los intentos antes de un reinicio', async () => {
    pending[0].attempts = 5;
    await service.processNotifications();
    expect(send).not.toHaveBeenCalled();
    expect(pending[0].status).toBe('failed');
  });

  it('permite desactivar los avisos sin consultar ni modificar la base', async () => {
    jest.spyOn(settings, 'get').mockReturnValue('false');
    await service.processNotifications();
    expect(exclusive).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('no procesa ni consume los pendientes cuando falta la configuración de correo', async () => {
    jest
      .spyOn(settings, 'get')
      .mockImplementation((key: string) =>
        key === 'COURSE_NOTIFICATIONS_ENABLED' ? 'true' : '',
      );
    await service.processNotifications();
    expect(exclusive).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('no envía si otra instancia mantiene el bloqueo del procesador', async () => {
    exclusive.mockImplementationOnce(() => Promise.resolve());
    await service.processNotifications();
    expect(collect).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
