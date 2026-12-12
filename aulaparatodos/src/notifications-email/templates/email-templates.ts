import {
  AssessmentApprovedPayload,
  CourseApprovedPayload,
  DonationReceiptPayload,
  EnrollmentConfirmationPayload,
  EnrollmentNotificationStatus,
  EnrollmentReceivedPayload,
  EnrollmentStatusUpdatedPayload,
  LoginAlertPayload,
  UserRegisterNotificationPayload,
} from '../interfaces/mail-payload.interfaces';
import type { PasswordResetPayload } from '../interfaces/password-reset-payload.interface';

function escapePasswordEmailHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function passwordResetTemplate(payload: PasswordResetPayload): string {
  return `
    <h2>Recuperación de contraseña</h2>
    <p>Hola ${escapePasswordEmailHtml(payload.userName)}.</p>
    <p>Recibimos una solicitud para restablecer tu contraseña de Aula Para Todos.</p>
    <p><a href="${escapePasswordEmailHtml(payload.resetUrl)}">Restablecer contraseña</a></p>
    <p>El enlace vence en ${payload.expiresInMinutes} minutos y puede utilizarse una sola vez.</p>
    <p>Si no solicitaste este cambio, podés ignorar este correo.</p>
  `;
}

export function passwordChangedTemplate(payload: { userName: string }): string {
  return `
    <h2>Contraseña actualizada</h2>
    <p>Hola ${escapePasswordEmailHtml(payload.userName)}.</p>
    <p>Tu contraseña de Aula Para Todos fue actualizada y se cerraron las sesiones anteriores.</p>
    <p>Si no realizaste este cambio, contactá al equipo de Aula Para Todos.</p>
  `;
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pendiente de aprobación',
  approved: 'Aprobada',
  rejected: 'Rechazada',
  canceled: 'Cancelada',
};

function formatEnrollmentStatus(status: EnrollmentNotificationStatus): string {
  return STATUS_LABELS[status.toLowerCase()] ?? status;
}

export function loginAlertTemplate(payload: LoginAlertPayload): string {
  return `
    <h2>Nuevo inicio de sesión</h2>
    <p>Hola ${payload.userName}, detectamos un inicio de sesión en tu cuenta.</p>
    <p>Fecha: ${new Date(payload.loginDate).toLocaleString('es-AR')}</p>
    <p>IP: ${payload.ip}</p>
    <p>Dispositivo: ${payload.userAgent}</p>
  `;
}

export function userRegisterTemplate(
  payload: UserRegisterNotificationPayload,
): string {
  return `
    <h2>¡Bienvenido/a a Aula Para Todos!</h2>
    <p>Hola ${payload.userName}, tu cuenta fue creada con éxito.</p>
    <p><a href="${payload.loginUrl}">Iniciar sesión</a></p>
    <p><a href="${payload.coursesCatalogUrl}">Ver catálogo de cursos</a></p>
  `;
}

export function donationReceiptTemplate(
  payload: DonationReceiptPayload,
): string {
  return `
    <h2>¡Gracias por tu donación!</h2>
    <p>Hola ${payload.donorName}, recibimos tu donación.</p>
    <p>Monto: $${payload.amount}</p>
    <p>Fecha: ${new Date(payload.dateDonor).toLocaleString('es-AR')}</p>
    <p>ID de pago: ${payload.paymentId}</p>
    ${payload.receiptUrl ? `<p><a href="${payload.receiptUrl}">Ver comprobante</a></p>` : ''}
  `;
}

export function enrollmentConfirmationTemplate(
  payload: EnrollmentConfirmationPayload,
): string {
  return `
    <h2>Inscripción confirmada</h2>
    <p>Hola ${payload.userName}, te inscribiste en el curso "${payload.courseTitle}".</p>
    <p>Fecha de inscripción: ${new Date(payload.enrollmentDate).toLocaleString('es-AR')}</p>
    <p><a href="${payload.courseUrl}">Ir al curso</a></p>
  `;
}

export function enrollmentReceivedTemplate(
  payload: EnrollmentReceivedPayload,
): string {
  const statusLabel = formatEnrollmentStatus(payload.status);
  const scopeText = payload.moduleTitle
    ? `al módulo "${payload.moduleTitle}" del curso "${payload.courseTitle}"`
    : `al curso "${payload.courseTitle}"`;

  return `
    <h2>Recibimos tu solicitud de inscripción</h2>
    <p>Hola ${payload.userName}, recibimos correctamente tu inscripción ${scopeText}.</p>
    <p><strong>Estado actual:</strong> ${statusLabel}</p>
    <p>Fecha de solicitud: ${new Date(payload.enrollmentDate).toLocaleString('es-AR')}</p>
    <p>Te notificaremos por correo en cuanto un administrador revise y actualice el estado de tu solicitud.</p>
    <p><a href="${payload.courseUrl}">Ver detalle del curso</a></p>
  `;
}

export function enrollmentStatusUpdatedTemplate(
  payload: EnrollmentStatusUpdatedPayload,
): string {
  const newStatusLabel = formatEnrollmentStatus(payload.status);
  const previousStatusLabel = payload.previousStatus
    ? formatEnrollmentStatus(payload.previousStatus)
    : null;
  const scopeText = payload.moduleTitle
    ? `para el módulo "${payload.moduleTitle}" del curso "${payload.courseTitle}"`
    : `para el curso "${payload.courseTitle}"`;

  let statusGuidance =
    'Puedes revisar el estado actualizado desde tu panel de cursos.';
  if (payload.status.toLowerCase() === 'approved') {
    statusGuidance =
      '¡Buenas noticias! Tu acceso ya fue habilitado y puedes ingresar al contenido.';
  } else if (payload.status.toLowerCase() === 'rejected') {
    statusGuidance =
      'En esta oportunidad tu solicitud no fue aprobada. Si tienes dudas, puedes contactar a nuestro equipo.';
  } else if (payload.status.toLowerCase() === 'canceled') {
    statusGuidance = 'Tu inscripción fue marcada como cancelada.';
  }

  return `
    <h2>Actualización del estado de tu solicitud</h2>
    <p>Hola ${payload.userName}, un administrador actualizó el estado de tu solicitud ${scopeText}.</p>
    ${previousStatusLabel ? `<p><strong>Estado anterior:</strong> ${previousStatusLabel}</p>` : ''}
    <p><strong>Nuevo estado:</strong> ${newStatusLabel}</p>
    <p>Fecha de actualización: ${new Date(payload.updatedAt).toLocaleString('es-AR')}</p>
    ${payload.adminNote ? `<p><strong>Observaciones:</strong> ${payload.adminNote}</p>` : ''}
    <p>${statusGuidance}</p>
    <p><a href="${payload.courseUrl}">Ir al curso</a></p>
  `;
}

export function assessmentApprovedTemplate(
  payload: AssessmentApprovedPayload,
): string {
  return `
    <h2>¡Evaluación aprobada!</h2>
    <p>Felicitaciones ${payload.studentName}, aprobaste "${payload.assessmentTitle}" del curso "${payload.courseTitle}".</p>
    <p>Puntaje: ${payload.score} / ${payload.maxScore}</p>
    <p><a href="${payload.nextStepUrl}">Continuar</a></p>
  `;
}

export function courseApprovedTemplate(payload: CourseApprovedPayload): string {
  const downloadUrl = payload.certificateDownloadUrl || payload.certificateUrl;

  return `
    <h2>¡Felicitaciones! Completaste el curso</h2>
    <p>Hola ${payload.studentName}, completaste y aprobaste satisfactoriamente el curso "${payload.courseTitle}".</p>
    <p>Fecha de finalización: ${new Date(payload.completionDate).toLocaleString('es-AR')}</p>
    ${payload.finalScore !== undefined ? `<p><strong>Nota final:</strong> ${payload.finalScore}</p>` : ''}
    ${payload.certificateCode ? `<p><strong>Código de verificación del certificado:</strong> ${payload.certificateCode}</p>` : ''}
    ${payload.certificatePdfBase64 ? '<p>Adjuntamos tu certificado oficial en formato PDF a este correo.</p>' : ''}
    ${downloadUrl ? `<p><a href="${downloadUrl}">Descargar certificado</a></p>` : ''}
    ${payload.certificateUrl && payload.certificateDownloadUrl && payload.certificateUrl !== payload.certificateDownloadUrl ? `<p><a href="${payload.certificateUrl}">Ver certificado en la plataforma</a></p>` : ''}
  `;
}
