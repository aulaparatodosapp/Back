import type { CourseUpdateEmailPayload } from '../course-updates/course-notifications.types';

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  );
}

export function courseUpdateTemplate(
  payload: CourseUpdateEmailPayload,
): string {
  const course = escapeHtml(payload.courseTitle);
  let title: string;
  let body: string;
  switch (payload.kind) {
    case 'donation_invitation':
      title = 'Ayudanos a seguir acercando educación';
      body =
        '<p>Tu aporte ayuda a sostener Aula Para Todos y a continuar creando contenido educativo.</p><p>Si querés colaborar, podés hacer una donación desde la plataforma. La donación es voluntaria y cualquier aporte suma.</p><p>Con una donación confirmada, tu cuenta también obtiene el beneficio de contenido Premium, respetando las condiciones de acceso a cada curso.</p>';
      break;
    case 'course_published':
      title = '¡Hay un nuevo curso disponible!';
      body = `<p>Ya podés conocer el curso <strong>${course}</strong> y consultar su inscripción.</p>`;
      break;
    case 'premium_unlocked':
      title = '¡Tu donación habilitó el contenido Premium!';
      body =
        '<p>Tu donación fue confirmada. Gracias a tu aporte, tu cuenta tiene habilitado el beneficio de acceso al contenido Premium.</p><p>Explorá el catálogo y consultá las condiciones de inscripción y acceso a cada curso y módulo.</p>';
      break;
    case 'premium_content':
    case 'lessons_added': {
      const lessons = payload.lessons ?? [];
      title =
        payload.kind === 'premium_content'
          ? 'Hay contenido Premium nuevo'
          : 'Nuevas clases en tu curso';
      const items = lessons
        .slice(0, 20)
        .map(
          (lesson) =>
            `<li>${escapeHtml(lesson.moduleTitle)}: ${escapeHtml(lesson.title)}${lesson.premium ? ' <strong>(Premium)</strong>' : ''}</li>`,
        )
        .join('');
      body = `<p>Se agregaron ${lessons.length} clases a <strong>${course}</strong>.</p><ul>${items}</ul>${lessons.length > 20 ? `<p>Y ${lessons.length - 20} clases más. Consultá el contenido completo desde tu panel.</p>` : ''}${payload.kind === 'premium_content' ? '<p>Te avisamos porque tu cuenta tiene una donación confirmada. Consultá el curso y sus condiciones de inscripción en la plataforma.</p>' : ''}`;
      break;
    }
    case 'evaluation_reminder': {
      title = 'Tu evaluación abrirá próximamente';
      const opening = payload.startsAt
        ? new Date(payload.startsAt).toLocaleString('es-AR', {
            timeZone: 'America/Argentina/Buenos_Aires',
          })
        : '';
      body = `<p>Recordatorio de ${payload.reminderMinutes} minutos: la evaluación <strong>${escapeHtml(payload.evaluationTitle ?? '')}</strong> de <strong>${course}</strong> abrirá el ${escapeHtml(opening)} (hora de Argentina).</p><p>Prepará lo necesario y consultá tu panel para ver la duración y las condiciones.</p>`;
      break;
    }
    case 'evaluation_result': {
      title = payload.passed
        ? '¡Aprobaste tu evaluación!'
        : 'Resultado de tu evaluación';
      const number = (value: number | undefined) =>
        typeof value === 'number' && Number.isFinite(value)
          ? value.toLocaleString('es-AR', { maximumFractionDigits: 2 })
          : '—';
      body = `<p>Tu evaluación <strong>${escapeHtml(payload.evaluationTitle ?? '')}</strong> de <strong>${course}</strong> fue corregida.</p><p><strong>Resultado: ${payload.passed ? 'Aprobada' : 'Desaprobada'}</strong><br>Nota: ${number(payload.grade)}/100<br>Puntaje: ${number(payload.score)}/${number(payload.maxScore)}<br>Intento: ${number(payload.attemptNumber)}</p><p>Consultá tu panel para revisar tus resultados y próximos pasos.</p>`;
      break;
    }
    case 'evaluation_opened': {
      title = 'Tenés una evaluación habilitada';
      const formatDate = (value: string | undefined) =>
        value
          ? escapeHtml(
              new Date(value).toLocaleString('es-AR', {
                timeZone: 'America/Argentina/Buenos_Aires',
              }),
            )
          : '';
      body = `<p>La evaluación <strong>${escapeHtml(payload.evaluationTitle ?? '')}</strong> de <strong>${course}</strong> está disponible.</p><p>Inicio: ${formatDate(payload.startsAt)}<br>Cierre: ${formatDate(payload.endsAt)} (hora de Argentina).</p>`;
      break;
    }
    case 'evaluation_closed':
      title = 'Se cerró una evaluación';
      body = `<p>La evaluación <strong>${escapeHtml(payload.evaluationTitle ?? '')}</strong> de <strong>${course}</strong> ya no se encuentra disponible. Revisá tu panel para consultar tus resultados y próximas actividades.</p>`;
      break;
  }
  return `<h2>${title}</h2><p>Hola ${escapeHtml(payload.userName)},</p>${body}<p><a href="${escapeHtml(payload.courseUrl)}">${payload.kind === 'donation_invitation' ? 'Quiero colaborar' : 'Ver en Aula Para Todos'}</a></p>`;
}
