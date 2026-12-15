import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { NotificationsEmailService } from '../notifications-email.service';
import { CourseNotificationsRepository } from './course-notifications.repository';
import type { CourseNotificationDelivery } from './entities/course-notification-delivery.entity';
import type { EntityManager } from 'typeorm';

@Injectable()
export class CourseNotificationsService {
  private readonly logger = new Logger(CourseNotificationsService.name);
  private readonly maxAttempts = 5;

  constructor(
    private readonly configService: ConfigService,
    private readonly repository: CourseNotificationsRepository,
    private readonly emails: NotificationsEmailService,
  ) {}

  @Cron('0 * * * * *', {
    name: 'course-update-notifications',
    timeZone: 'America/Argentina/Buenos_Aires',
    waitForCompletion: true,
  })
  async processScheduledNotifications(): Promise<void> {
    // Un solo temporizador evita que los recordatorios desplacen la revisión del catálogo.
    if (new Date().getUTCMinutes() % 5 === 0) await this.processNotifications();
    else await this.processReminders();
  }

  async processNotifications(): Promise<void> {
    try {
      await this.runOnce();
    } catch (error) {
      this.logger.error(
        'No se pudieron procesar las novedades de cursos',
        error instanceof Error ? error.message : 'Error desconocido',
      );
    }
  }

  async processReminders(): Promise<void> {
    try {
      await this.runOnce(true);
    } catch (error) {
      this.logger.error(
        'No se pudieron procesar los recordatorios de evaluaciones',
        error instanceof Error ? error.message : 'Error desconocido',
      );
    }
  }

  async runOnce(remindersOnly = false): Promise<void> {
    if (
      this.configService.get<string>('COURSE_NOTIFICATIONS_ENABLED') !== 'true'
    )
      return;
    if (
      !this.configService.get<string>('BREVO_API_KEY')?.trim() ||
      !this.configService.get<string>('BREVO_SENDER_EMAIL')?.trim()
    ) {
      throw new Error(
        'Las novedades requieren BREVO_API_KEY y BREVO_SENDER_EMAIL.',
      );
    }
    await this.repository.runExclusive(async (runner) => {
      const now = new Date();
      let queued = remindersOnly
        ? 0
        : await this.repository.collectChanges(runner, now);
      if (
        now.getUTCMinutes() % 2 === 0 &&
        this.donationInvitationsEnabled(now)
      ) {
        queued += await this.repository.queueDonationInvitations(runner, now);
      }
      const pending = await this.repository.findPending(
        runner.manager,
        now,
        50,
        remindersOnly,
      );
      for (const delivery of pending) {
        await this.deliver(runner.manager, delivery);
      }
      this.logger.log(
        `Novedades: ${queued} avisos registrados; ${pending.length} envíos procesados.`,
      );
    });
  }

  private donationInvitationsEnabled(now: Date): boolean {
    if (
      this.configService.get<string>('DONATION_INVITATIONS_ENABLED') !== 'true'
    )
      return false;

    const pausedUntil = this.configService
      .get<string>('DONATION_INVITATIONS_PAUSED_UNTIL')
      ?.trim();

    return !pausedUntil || now.getTime() >= Date.parse(pausedUntil);
  }

  private async deliver(
    manager: EntityManager,
    delivery: CourseNotificationDelivery,
  ): Promise<void> {
    const now = new Date();
    if (
      delivery.kind === 'donation_invitation' &&
      !this.donationInvitationsEnabled(now)
    ) {
      delivery.status = 'canceled';
      await this.repository.saveDelivery(manager, delivery);
      return;
    }
    const recipient = await this.repository.findRecipient(
      manager,
      delivery,
      now,
    );
    if (!recipient) {
      delivery.status = 'canceled';
      await this.repository.saveDelivery(manager, delivery);
      return;
    }
    if (delivery.attempts >= this.maxAttempts) {
      delivery.status = 'failed';
      await this.repository.saveDelivery(manager, delivery);
      return;
    }
    delivery.attempts += 1;
    // Persistir el intento antes de contactar al proveedor también cubre reinicios.
    await this.repository.saveDelivery(manager, delivery);
    const result = await this.emails.sendCourseUpdate(
      recipient.email,
      { ...delivery.data, kind: delivery.kind, userName: recipient.name },
      delivery.id,
    );
    if (result) {
      delivery.status = 'sent';
      delivery.sentAt = new Date();
      delivery.messageId = result.messageId;
    } else {
      delivery.status =
        delivery.attempts >= this.maxAttempts ? 'failed' : 'pending';
      delivery.nextAttemptAt = new Date(
        now.getTime() + Math.min(60, 5 * 2 ** (delivery.attempts - 1)) * 60_000,
      );
    }
    await this.repository.saveDelivery(manager, delivery);
  }
}
