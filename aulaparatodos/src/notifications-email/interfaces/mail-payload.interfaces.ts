export type EnrollmentNotificationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'canceled'
  | (string & {});

export interface BrevoEmailAttachment {
  name: string;
  content: string; // Base64 del archivo (ej. PDF del certificado)
}

export interface LoginAlertPayload {
  userName: string;
  ip: string;
  userAgent: string;
  loginDate: Date;
}

export interface UserRegisterNotificationPayload {
  userName: string;
  loginUrl: string; // permite poner un botón directo "Signin"
  coursesCatalogUrl: string; // permite poner un botón directo "Ver catalogo de cursos"
}

export interface DonationReceiptPayload {
  donorName: string;
  amount: number;
  dateDonor: Date;
  paymentId: string;
  receiptUrl?: string;
}

export interface EnrollmentConfirmationPayload {
  courseTitle: string;
  userName: string;
  enrollmentDate: Date;
  courseUrl: string; // permite poner un botón directo "Ir al curso"
}

export interface EnrollmentReceivedPayload {
  userName: string;
  courseTitle: string;
  status: EnrollmentNotificationStatus;
  enrollmentDate: Date;
  courseUrl: string;
  moduleTitle?: string;
}

export interface EnrollmentStatusUpdatedPayload {
  userName: string;
  courseTitle: string;
  status: EnrollmentNotificationStatus;
  previousStatus?: EnrollmentNotificationStatus;
  moduleTitle?: string;
  updatedAt: Date;
  adminNote?: string;
  courseUrl: string;
}

export interface AssessmentApprovedPayload {
  studentName: string;
  courseTitle: string;
  assessmentTitle: string;
  score: number;
  maxScore: number;
  nextStepUrl: string;
}

export interface CourseApprovedPayload {
  studentName: string;
  courseTitle: string;
  completionDate: Date;
  finalScore?: number;
  certificateCode?: string;
  certificateUrl?: string;
  certificateDownloadUrl?: string;
  certificatePdfBase64?: string;
  certificateFileName?: string;
}

export type CourseCompletedPayload = CourseApprovedPayload;
