import { createHash } from 'node:crypto';
import type {
  EvaluationNoticeState,
  NotificationCheckpointData,
  NotificationSnapshot,
  PlannedCourseNotification,
} from './course-notifications.types';

export function evaluationNoticeState(
  evaluation: NotificationSnapshot['evaluations'][number],
  courseActive: boolean,
  now: Date,
): EvaluationNoticeState {
  if (!courseActive || !evaluation.active) return 'inactive';
  if (now < evaluation.startsAt) return 'scheduled';
  return now < evaluation.endsAt ? 'open' : 'closed';
}

export function planCourseNotifications(
  snapshot: NotificationSnapshot,
  previous: NotificationCheckpointData | null,
  now: Date,
): {
  checkpoint: NotificationCheckpointData;
  notifications: PlannedCourseNotification[];
} {
  const checkpoint: NotificationCheckpointData = {
    courses: { ...previous?.courses },
    lessons: { ...previous?.lessons },
    evaluations: { ...previous?.evaluations },
    premiumDonors: Object.fromEntries(
      (snapshot.premiumDonors ?? []).map((donor) => [
        donor.userId,
        donor.donationId,
      ]),
    ),
    results: { ...previous?.results },
    reminders: { ...previous?.reminders },
  };
  const notifications: PlannedCourseNotification[] = [];
  const courses = new Map(
    snapshot.courses.map((course) => [course.id, course]),
  );
  const students = new Set(snapshot.students.map((student) => student.id));
  const publishedNow = new Set<string>();
  const donors = new Set(
    (snapshot.premiumDonors ?? [])
      .map((donor) => donor.userId)
      .filter((id) => students.has(id)),
  );
  const enrolled = (courseId: string) =>
    snapshot.enrollments.filter(
      (enrollment) =>
        enrollment.courseId === courseId && students.has(enrollment.userId),
    );

  for (const course of snapshot.courses) {
    if (previous && course.active && !checkpoint.courses[course.id]) {
      publishedNow.add(course.id);
      notifications.push({
        eventKey: `course:${course.id}`,
        kind: 'course_published',
        userIds: [...students],
        data: { courseId: course.id, courseTitle: course.title },
      });
    }
    checkpoint.courses[course.id] =
      checkpoint.courses[course.id] === true || course.active;
  }

  const lessonsByCourse = new Map<string, NotificationSnapshot['lessons']>();
  for (const lesson of snapshot.lessons) {
    const active = courses.get(lesson.courseId)?.active === true;
    if (
      previous &&
      active &&
      !checkpoint.lessons[lesson.id] &&
      !publishedNow.has(lesson.courseId)
    ) {
      const group = lessonsByCourse.get(lesson.courseId) ?? [];
      group.push(lesson);
      lessonsByCourse.set(lesson.courseId, group);
    }
    // La primera revisión establece una base sin anunciar contenido histórico.
    checkpoint.lessons[lesson.id] =
      !previous || checkpoint.lessons[lesson.id] === true || active;
  }
  for (const [courseId, lessons] of lessonsByCourse) {
    const enrolledIds = new Set(
      enrolled(courseId).map((entry) => entry.userId),
    );
    const groups = [
      {
        kind: 'lessons_added' as const,
        variant: 'standard',
        lessons: lessons.filter((lesson) => !lesson.premium),
        userIds: [...enrolledIds].filter((id) => !donors.has(id)),
      },
      {
        kind: 'lessons_added' as const,
        variant: 'donor-enrolled',
        lessons,
        userIds: [...enrolledIds].filter((id) => donors.has(id)),
      },
      {
        kind: 'premium_content' as const,
        variant: 'donor-catalog',
        lessons: lessons.filter((lesson) => lesson.premium),
        userIds: [...donors].filter((id) => !enrolledIds.has(id)),
      },
    ];
    for (const group of groups) {
      if (!group.lessons.length || !group.userIds.length) continue;
      const digest = createHash('sha256')
        .update(
          group.lessons
            .map((lesson) => lesson.id)
            .sort()
            .join(','),
        )
        .digest('hex');
      notifications.push({
        eventKey: `lessons:${courseId}:${digest}:${group.variant}`,
        kind: group.kind,
        userIds: group.userIds,
        data: {
          courseId,
          courseTitle: courses.get(courseId)!.title,
          lessons: group.lessons.map((lesson) => ({
            id: lesson.id,
            title: lesson.title,
            moduleTitle: lesson.moduleTitle,
            premium: lesson.premium === true,
          })),
        },
      });
    }
  }

  for (const donor of snapshot.premiumDonors ?? []) {
    if (
      !previous?.premiumDonors ||
      previous.premiumDonors[donor.userId] ||
      !students.has(donor.userId)
    )
      continue;
    notifications.push({
      eventKey: `premium:${donor.donationId}`,
      kind: 'premium_unlocked',
      userIds: [donor.userId],
      data: { courseId: null, courseTitle: 'Contenido Premium' },
    });
  }

  for (const evaluation of snapshot.evaluations) {
    const state = evaluationNoticeState(
      evaluation,
      courses.get(evaluation.courseId)?.active === true,
      now,
    );
    const old = previous?.evaluations[evaluation.id];
    const changed = old?.state !== state;
    const revision = (old?.revision ?? 0) + (changed ? 1 : 0);
    checkpoint.evaluations[evaluation.id] = { state, revision };
    const userIds = enrolled(evaluation.courseId)
      .filter((enrollment) =>
        snapshot.moduleAccesses.some(
          (access) =>
            access.enrollmentId === enrollment.id &&
            access.userId === enrollment.userId &&
            access.moduleId === evaluation.moduleId,
        ),
      )
      .map((enrollment) => enrollment.userId);
    const data = {
      courseId: evaluation.courseId,
      courseTitle: courses.get(evaluation.courseId)!.title,
      evaluationId: evaluation.id,
      evaluationTitle: evaluation.title,
      moduleId: evaluation.moduleId,
      startsAt: evaluation.startsAt.toISOString(),
      endsAt: evaluation.endsAt.toISOString(),
    };
    if (state === 'scheduled') {
      for (const minutes of [60, 30] as const) {
        const readyAt = new Date(
          evaluation.startsAt.getTime() - minutes * 60_000,
        );
        if (now.getTime() >= readyAt.getTime() + 5 * 60_000) continue;
        const key = `reminder:${evaluation.id}:${data.startsAt}:${minutes}`;
        const alreadyQueued = new Set(checkpoint.reminders![key] ?? []);
        const recipients = userIds.filter((id) => !alreadyQueued.has(id));
        if (recipients.length) {
          notifications.push({
            eventKey: key,
            kind: 'evaluation_reminder',
            userIds: recipients,
            data: { ...data, reminderMinutes: minutes },
            readyAt,
          });
          checkpoint.reminders![key] = [...alreadyQueued, ...recipients];
        }
      }
    }
    if (!previous || !changed) continue;
    const opened = state === 'open';
    const closed =
      old?.state === 'open' ||
      (old?.state === 'scheduled' && state === 'closed');
    if (!opened && !closed) continue;
    notifications.push({
      eventKey: `evaluation:${evaluation.id}:${revision}`,
      kind: opened ? 'evaluation_opened' : 'evaluation_closed',
      userIds: [...new Set(userIds)],
      data,
    });
  }
  for (const result of snapshot.results ?? []) {
    const finished =
      result.finished &&
      result.grade !== null &&
      result.passed !== null &&
      result.score !== null;
    checkpoint.results![result.id] = finished;
    if (
      !finished ||
      !previous?.results ||
      previous.results[result.id] ||
      !students.has(result.userId)
    )
      continue;
    notifications.push({
      eventKey: `result:${result.id}`,
      kind: 'evaluation_result',
      userIds: [result.userId],
      data: {
        courseId: result.courseId,
        courseTitle: courses.get(result.courseId)!.title,
        evaluationId: result.evaluationId,
        evaluationTitle: result.evaluationTitle,
        moduleId: result.moduleId,
        attemptId: result.id,
        attemptNumber: result.attemptNumber,
        grade: result.grade!,
        score: result.score!,
        maxScore: result.maxScore,
        passed: result.passed!,
      },
    });
  }
  return { checkpoint, notifications };
}
