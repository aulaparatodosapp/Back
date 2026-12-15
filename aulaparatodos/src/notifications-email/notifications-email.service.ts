import { forumReplyTemplate } from './templates/forum-reply.template';
import type { ForumReplyPayload } from './templates/forum-reply.template';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AssessmentApprovedPayload,
  BrevoEmailAttachment,
  CourseApprovedPayload,
  CourseCompletedPayload,
  DonationReceiptPayload,
  EnrollmentConfirmationPayload,
  EnrollmentNotificationStatus,
  EnrollmentReceivedPayload,
  EnrollmentStatusUpdatedPayload,
  LoginAlertPayload,
  UserRegisterNotificationPayload,
} from './interfaces/mail-payload.interfaces';
import type { PasswordResetPayload } from './interfaces/password-reset-payload.interface';
import type { CourseUpdateEmailPayload } from './course-updates/course-notifications.types';
import { courseUpdateTemplate } from './templates/course-update.template';
import {
  assessmentApprovedTemplate,
  courseApprovedTemplate,
  donationReceiptTemplate,
  enrollmentConfirmationTemplate,
  enrollmentReceivedTemplate,
  enrollmentStatusUpdatedTemplate,
  loginAlertTemplate,
  passwordChangedTemplate,
  passwordResetTemplate,
  userRegisterTemplate,
} from './templates/email-templates';

export interface BrevoSendEmailResponse {
  messageId: string;
}

@Injectable()
export class NotificationsEmailService {
  private readonly logger = new Logger(NotificationsEmailService.name);
  private readonly brevoApiUrl = 'https://api.brevo.com/v3/smtp/email';

  constructor(private readonly configService: ConfigService) {}

  private getFrontendBaseUrl(): string {
    const rawUrl: string =
      this.configService.get('FRONTEND_ORIGIN') ||
      this.configService.get('FRONTEND_URL') ||
      'http://localhost:5173';
    const trimmed = rawUrl.trim();
    return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
  }

  private getSenderConfig(): { email: string; name: string } | null {
    const rawEmail: string | undefined =
      this.configService.get('BREVO_SENDER_EMAIL');
    const rawName: string =
      this.configService.get('BREVO_SENDER_NAME') || 'Aula Para Todos';

    const email = rawEmail?.trim();
    const name = rawName.trim() || 'Aula Para Todos';

    if (!email) {
      this.logger.warn(
        'Falta configurar BREVO_SENDER_EMAIL en las variables de entorno.',
      );
      return null;
    }

    return { email, name };
  }

  private buildSafeFileSlug(value: string): string {
    return (
      value
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'curso'
    );
  }

  private async sendEmail(
    to: { email: string; name?: string },
    subject: string,
    htmlContent: string,
    attachments?: BrevoEmailAttachment[],
    options?: { idempotencyKey: string },
  ): Promise<BrevoSendEmailResponse | null> {
    const apiKey: string | undefined = this.configService.get('BREVO_API_KEY');
    if (!apiKey) {
      this.logger.warn(
        'Falta configurar BREVO_API_KEY en las variables de entorno.',
      );
      return null;
    }

    const sender = this.getSenderConfig();
    if (!sender) {
      return null;
    }

    try {
      const requestBody: Record<string, unknown> = {
        sender,
        to: [
          to.name ? { email: to.email, name: to.name } : { email: to.email },
        ],
        subject,
        htmlContent,
      };

      if (attachments && attachments.length > 0) {
        requestBody.attachment = attachments;
      }
      if (options) {
        requestBody.headers = { IdempotencyKey: options.idempotencyKey };
      }

      const response = await fetch(this.brevoApiUrl, {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal: options ? AbortSignal.timeout(15_000) : undefined,
      });

      if (!response.ok) {
        const errorText = await response.text();
        if (
          options &&
          /idempotency key has already been processed/i.test(errorText)
        ) {
          // Brevo ya aceptó este envío en un intento anterior.
          return { messageId: `deduplicated:${options.idempotencyKey}` };
        }
        this.logger.error(
          `Error al enviar correo a ${to.email} desde "${sender.email}" vía Brevo (${response.status}): ${errorText}`,
        );
        return null;
      }

      const data = (await response.json()) as BrevoSendEmailResponse;
      this.logger.log(
        `Correo "${subject}" enviado a ${to.email} (messageId: ${data.messageId})`,
      );
      return data;
    } catch (error) {
      this.logger.error(
        `Error de red al enviar correo a ${to.email} vía Brevo: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  async sendPasswordReset(
    email: string,
    payload: PasswordResetPayload,
  ): Promise<BrevoSendEmailResponse | null> {
    return this.sendEmail(
      { email, name: payload.userName },
      'Recuperá tu contraseña - Aula Para Todos',
      passwordResetTemplate(payload),
    );
  }

  async sendCourseUpdate(
    email: string,
    payload: Omit<CourseUpdateEmailPayload, 'courseUrl'>,
    idempotencyKey: string,
  ): Promise<BrevoSendEmailResponse | null> {
    let baseUrl: URL;
    try {
      baseUrl = new URL(this.getFrontendBaseUrl());
      if (!['http:', 'https:'].includes(baseUrl.protocol))
        throw new Error('Protocolo inválido');
    } catch {
      this.logger.error(
        'La URL del frontend no es válida para las novedades de cursos.',
      );
      return null;
    }
    const subjects = {
      course_published: 'Nuevo curso disponible',
      lessons_added: 'Nuevas clases en tu curso',
      donation_invitation: 'Tu aporte ayuda a sostener Aula Para Todos',
      premium_unlocked: 'Tu acceso Premium está habilitado',
      premium_content: 'Nuevas clases Premium disponibles',
      evaluation_reminder: `Recordatorio de evaluación (${payload.reminderMinutes} minutos)`,
      evaluation_result: payload.passed
        ? 'Evaluación aprobada'
        : 'Evaluación desaprobada',
      evaluation_opened: 'Evaluación habilitada',
      evaluation_closed: 'Evaluación cerrada',
    };
    const path =
      (payload.kind === 'course_published' ||
        payload.kind === 'premium_content') &&
      payload.courseId
        ? `/cursos/${encodeURIComponent(payload.courseId)}`
        : payload.kind === 'premium_unlocked'
          ? '/cursos'
          : payload.kind === 'donation_invitation'
            ? '/dashboard/donaciones'
            : '/dashboard/cursos';
    return this.sendEmail(
      { email, name: payload.userName },
      `${subjects[payload.kind]}: ${payload.courseTitle}`.replace(
        /[\r\n]+/g,
        ' ',
      ),
      courseUpdateTemplate({
        ...payload,
        courseUrl: new URL(path, baseUrl).toString(),
      }),
      undefined,
      { idempotencyKey },
    );
  }

  async sendPasswordChanged(
    email: string,
    payload: { userName: string },
  ): Promise<BrevoSendEmailResponse | null> {
    return this.sendEmail(
      { email, name: payload.userName },
      'Tu contraseña fue actualizada - Aula Para Todos',
      passwordChangedTemplate(payload),
    );
  }

  async sendLoginAlert(
    email: string,
    payload: Partial<LoginAlertPayload> & { userName: string },
  ): Promise<BrevoSendEmailResponse | null> {
    const fullPayload: LoginAlertPayload = {
      userName: payload.userName,
      ip: payload.ip || 'Desconocida',
      userAgent: payload.userAgent || 'Desconocido',
      loginDate: payload.loginDate ?? new Date(),
    };
    const html = loginAlertTemplate(fullPayload);
    return this.sendEmail(
      { email, name: fullPayload.userName },
      'Alerta de nuevo inicio de sesión - Aula Para Todos',
      html,
    );
  }

  async sendUserRegister(
    email: string,
    payload: Partial<UserRegisterNotificationPayload> & { userName: string },
  ): Promise<BrevoSendEmailResponse | null> {
    const baseUrl = this.getFrontendBaseUrl();
    const fullPayload: UserRegisterNotificationPayload = {
      userName: payload.userName,
      loginUrl: payload.loginUrl || `${baseUrl}/login`,
      coursesCatalogUrl: payload.coursesCatalogUrl || `${baseUrl}/cursos`,
    };
    const html = userRegisterTemplate(fullPayload);
    return this.sendEmail(
      { email, name: fullPayload.userName },
      '¡Bienvenido/a a Aula Para Todos!',
      html,
    );
  }

  async sendDonationReceipt(
    email: string,
    payload: Partial<DonationReceiptPayload> & {
      amount: number;
      paymentId: string;
    },
  ): Promise<BrevoSendEmailResponse | null> {
    const fullPayload: DonationReceiptPayload = {
      donorName: payload.donorName || 'Donante',
      amount: payload.amount,
      dateDonor: payload.dateDonor ?? new Date(),
      paymentId: payload.paymentId,
      receiptUrl: payload.receiptUrl,
    };
    const html = donationReceiptTemplate(fullPayload);
    return this.sendEmail(
      { email, name: fullPayload.donorName },
      'Comprobante de tu donación - Aula Para Todos',
      html,
    );
  }

  async sendEnrollmentConfirmation(
    email: string,
    payload: Partial<EnrollmentConfirmationPayload> & {
      userName: string;
      courseTitle: string;
    },
  ): Promise<BrevoSendEmailResponse | null> {
    const baseUrl = this.getFrontendBaseUrl();
    const fullPayload: EnrollmentConfirmationPayload = {
      userName: payload.userName,
      courseTitle: payload.courseTitle,
      enrollmentDate: payload.enrollmentDate ?? new Date(),
      courseUrl: payload.courseUrl || `${baseUrl}/cursos`,
    };
    const html = enrollmentConfirmationTemplate(fullPayload);
    return this.sendEmail(
      { email, name: fullPayload.userName },
      `Inscripción confirmada: ${fullPayload.courseTitle}`,
      html,
    );
  }

  async sendEnrollmentReceived(
    email: string,
    payload: Partial<EnrollmentReceivedPayload> & {
      userName: string;
      courseTitle: string;
    },
  ): Promise<BrevoSendEmailResponse | null> {
    const baseUrl = this.getFrontendBaseUrl();
    const fullPayload: EnrollmentReceivedPayload = {
      userName: payload.userName,
      courseTitle: payload.courseTitle,
      status: payload.status || 'pending',
      enrollmentDate: payload.enrollmentDate ?? new Date(),
      courseUrl: payload.courseUrl || `${baseUrl}/cursos`,
      moduleTitle: payload.moduleTitle,
    };
    const html = enrollmentReceivedTemplate(fullPayload);
    return this.sendEmail(
      { email, name: fullPayload.userName },
      `Solicitud de inscripción recibida: ${fullPayload.courseTitle}`,
      html,
    );
  }

  async sendEnrollmentStatusUpdated(
    email: string,
    payload: Partial<EnrollmentStatusUpdatedPayload> & {
      userName: string;
      courseTitle: string;
      status: EnrollmentNotificationStatus;
    },
  ): Promise<BrevoSendEmailResponse | null> {
    const baseUrl = this.getFrontendBaseUrl();
    const fullPayload: EnrollmentStatusUpdatedPayload = {
      userName: payload.userName,
      courseTitle: payload.courseTitle,
      status: payload.status,
      previousStatus: payload.previousStatus,
      moduleTitle: payload.moduleTitle,
      updatedAt: payload.updatedAt ?? new Date(),
      adminNote: payload.adminNote,
      courseUrl: payload.courseUrl || `${baseUrl}/cursos`,
    };
    const html = enrollmentStatusUpdatedTemplate(fullPayload);
    const subjectScope = fullPayload.moduleTitle
      ? `${fullPayload.moduleTitle} - ${fullPayload.courseTitle}`
      : fullPayload.courseTitle;

    return this.sendEmail(
      { email, name: fullPayload.userName },
      `Actualización de tu solicitud: ${subjectScope}`,
      html,
    );
  }

  async sendForumReply(
    email: string,
    payload: Omit<ForumReplyPayload, 'url'> & { path: string },
  ): Promise<BrevoSendEmailResponse | null> {
    const { path, ...data } = payload;
    return this.sendEmail(
      { email, name: data.userName },
      `Respondieron tu pregunta: ${data.threadTitle}`,
      forumReplyTemplate({
        ...data,
        url: `${this.getFrontendBaseUrl()}${path}`,
      }),
    );
  }

  async sendAssessmentApproved(
    email: string,
    payload: AssessmentApprovedPayload,
  ): Promise<BrevoSendEmailResponse | null> {
    const html = assessmentApprovedTemplate(payload);
    return this.sendEmail(
      { email, name: payload.studentName },
      `¡Aprobaste ${payload.assessmentTitle}! - ${payload.courseTitle}`,
      html,
    );
  }

  async sendCourseApproved(
    email: string,
    payload: Partial<CourseApprovedPayload> & {
      studentName: string;
      courseTitle: string;
    },
  ): Promise<BrevoSendEmailResponse | null> {
    const fullPayload: CourseApprovedPayload = {
      studentName: payload.studentName,
      courseTitle: payload.courseTitle,
      completionDate: payload.completionDate ?? new Date(),
      finalScore: payload.finalScore,
      certificateCode: payload.certificateCode,
      certificateUrl: payload.certificateUrl,
      certificateDownloadUrl: payload.certificateDownloadUrl,
      certificatePdfBase64: payload.certificatePdfBase64,
      certificateFileName: payload.certificateFileName,
    };

    const attachments: BrevoEmailAttachment[] | undefined =
      fullPayload.certificatePdfBase64
        ? [
            {
              name:
                fullPayload.certificateFileName ||
                `certificado-${this.buildSafeFileSlug(fullPayload.courseTitle)}.pdf`,
              content: fullPayload.certificatePdfBase64,
            },
          ]
        : undefined;

    const html = courseApprovedTemplate(fullPayload);
    return this.sendEmail(
      { email, name: fullPayload.studentName },
      `¡Felicitaciones! Completaste ${fullPayload.courseTitle}`,
      html,
      attachments,
    );
  }

  async sendCourseCompleted(
    email: string,
    payload: Partial<CourseCompletedPayload> & {
      studentName: string;
      courseTitle: string;
    },
  ): Promise<BrevoSendEmailResponse | null> {
    return this.sendCourseApproved(email, payload);
  }
}
