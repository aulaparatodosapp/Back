export type CourseNotificationKind =
  | 'course_published'
  | 'lessons_added'
  | 'donation_invitation'
  | 'premium_unlocked'
  | 'premium_content'
  | 'evaluation_reminder'
  | 'evaluation_result'
  | 'evaluation_opened'
  | 'evaluation_closed';

export interface LessonNotice {
  id: string;
  title: string;
  moduleTitle: string;
  premium?: boolean;
}

export interface CourseNotificationData {
  courseId: string | null;
  courseTitle: string;
  lessons?: LessonNotice[];
  evaluationId?: string;
  evaluationTitle?: string;
  moduleId?: string;
  startsAt?: string;
  endsAt?: string;
  reminderMinutes?: 60 | 30;
  attemptId?: string;
  attemptNumber?: number;
  grade?: number;
  score?: number;
  maxScore?: number;
  passed?: boolean;
}

export interface CourseUpdateEmailPayload extends CourseNotificationData {
  kind: CourseNotificationKind;
  userName: string;
  courseUrl: string;
}

export interface NotificationSnapshot {
  courses: Array<{ id: string; title: string; active: boolean }>;
  lessons: Array<{
    id: string;
    title: string;
    moduleId: string;
    moduleTitle: string;
    courseId: string;
    premium?: boolean;
  }>;
  evaluations: Array<{
    id: string;
    title: string;
    moduleId: string;
    courseId: string;
    active: boolean;
    startsAt: Date;
    endsAt: Date;
  }>;
  students: Array<{ id: string }>;
  enrollments: Array<{ id: string; userId: string; courseId: string }>;
  moduleAccesses: Array<{
    userId: string;
    moduleId: string;
    enrollmentId: string;
  }>;
  premiumDonors?: Array<{ userId: string; donationId: string }>;
  results?: Array<{
    id: string;
    userId: string;
    courseId: string;
    moduleId: string;
    evaluationId: string;
    evaluationTitle: string;
    attemptNumber: number;
    grade: number | null;
    score: number | null;
    maxScore: number;
    passed: boolean | null;
    finished: boolean;
  }>;
}

export type EvaluationNoticeState =
  'inactive' | 'scheduled' | 'open' | 'closed';

export interface NotificationCheckpointData {
  courses: Record<string, boolean>;
  lessons: Record<string, boolean>;
  evaluations: Record<
    string,
    { state: EvaluationNoticeState; revision: number }
  >;
  premiumDonors?: Record<string, string>;
  results?: Record<string, boolean>;
  reminders?: Record<string, string[]>;
}

export interface PlannedCourseNotification {
  eventKey: string;
  kind: CourseNotificationKind;
  userIds: string[];
  data: CourseNotificationData;
  readyAt?: Date;
}
