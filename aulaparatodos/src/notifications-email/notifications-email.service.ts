import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AssessmentApprovedPayload,
  CourseApprovedPayload,
  DonationReceiptPayload,
  EnrollmentConfirmationPayload,
  LoginAlertPayload,
  UserRegisterNotificationPayload,
} from './interfaces/mail-payload.interfaces';
import type { PasswordResetPayload } from './interfaces/password-reset-payload.interface';
import {
  assessmentApprovedTemplate,
  courseApprovedTemplate,
  donationReceiptTemplate,
  enrollmentConfirmationTemplate,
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

  private async sendEmail(
    to: { email: string; name?: string },
    subject: string,
    htmlContent: string,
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
      const response = await fetch(this.brevoApiUrl, {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender,
          to: [
            to.name ? { email: to.email, name: to.name } : { email: to.email },
          ],
          subject,
          htmlContent,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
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
      coursesCatalogUrl: payload.coursesCatalogUrl || `${baseUrl}/courses`,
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
      courseUrl: payload.courseUrl || `${baseUrl}/courses`,
    };
    const html = enrollmentConfirmationTemplate(fullPayload);
    return this.sendEmail(
      { email, name: fullPayload.userName },
      `Inscripción confirmada: ${fullPayload.courseTitle}`,
      html,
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
      certificateUrl: payload.certificateUrl,
    };
    const html = courseApprovedTemplate(fullPayload);
    return this.sendEmail(
      { email, name: fullPayload.studentName },
      `¡Felicitaciones! Completaste ${fullPayload.courseTitle}`,
      html,
    );
  }
}
