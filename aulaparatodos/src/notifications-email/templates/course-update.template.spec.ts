import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { NotificationsEmailService } from '../notifications-email.service';
import { courseUpdateTemplate } from './course-update.template';

const data = {
  kind: 'lessons_added' as const,
  courseId: 'course',
  courseTitle: '<Curso>',
  userName: '<Alumno>',
  courseUrl: 'https://example.invalid/?x="test"',
  lessons: [
    {
      id: 'lesson',
      title: '<script>alert(1)</script>',
      moduleTitle: '<Módulo>',
    },
  ],
};

describe('Correos de novedades', () => {
  afterEach(() => jest.restoreAllMocks());

  it('escapa nombres, títulos y enlaces antes de formar HTML', () => {
    const html = courseUpdateTemplate(data);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;Alumno&gt;');
    expect(html).toContain('&lt;Módulo&gt;');
    expect(html).toContain('&quot;test&quot;');
  });

  it('invita a colaborar de forma voluntaria y enlaza a la pantalla de donaciones', async () => {
    const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ messageId: 'invitation' }), {
        status: 201,
      }),
    );
    const service = new NotificationsEmailService(
      new ConfigService({
        BREVO_API_KEY: 'fake-key',
        BREVO_SENDER_EMAIL: 'sender@example.invalid',
        FRONTEND_ORIGIN: 'https://example.invalid',
      }),
    );
    await service.sendCourseUpdate(
      'student@example.invalid',
      {
        kind: 'donation_invitation',
        courseId: null,
        courseTitle: 'Aula Para Todos',
        userName: '<Alumno>',
      },
      'invitation-id',
    );
    const requestBody = request.mock.calls[0][1]?.body;
    if (typeof requestBody !== 'string')
      throw new Error('Se esperaba un correo JSON');
    const body = JSON.parse(requestBody) as {
      htmlContent: string;
      subject: string;
      headers: { IdempotencyKey: string };
    };
    expect(body.htmlContent).toContain('La donación es voluntaria');
    expect(body.htmlContent).toContain(
      'https://example.invalid/dashboard/donaciones',
    );
    expect(body.htmlContent).toContain('Quiero colaborar');
    expect(body.htmlContent).toContain('&lt;Alumno&gt;');
    expect(body.headers.IdempotencyKey).toBe('invitation-id');
  });

  it.each([
    [86.5, true, 'Aprobada', '86,5/100'],
    [0, false, 'Desaprobada', '0/100'],
  ] as const)(
    'muestra la nota %s y el resultado sin perder las notas cero',
    (grade, passed, label, displayed) => {
      const html = courseUpdateTemplate({
        ...data,
        kind: 'evaluation_result',
        evaluationTitle: '<Evaluación>',
        grade,
        passed,
        score: grade / 10,
        maxScore: 10,
        attemptNumber: 2,
      });
      expect(html).toContain(label);
      expect(html).toContain(displayed);
      expect(html).toContain('Intento: 2');
      expect(html).toContain('&lt;Evaluación&gt;');
    },
  );

  it.each([60, 30] as const)(
    'indica la fecha argentina y el recordatorio de %s minutos',
    (minutes) => {
      const html = courseUpdateTemplate({
        ...data,
        kind: 'evaluation_reminder',
        reminderMinutes: minutes,
        evaluationTitle: '<Evaluación>',
        startsAt: '2026-12-14T14:00:00Z',
      });
      expect(html).toContain(`Recordatorio de ${minutes} minutos`);
      expect(html).toContain('11:00');
      expect(html).not.toContain('<Evaluación>');
    },
  );

  it('explica el beneficio Premium sin prometer inscripciones o permisos que no existen', () => {
    const html = courseUpdateTemplate({
      ...data,
      kind: 'premium_unlocked',
      courseId: null,
      lessons: undefined,
    });
    expect(html).toContain('donación fue confirmada');
    expect(html).toContain('condiciones de inscripción');
  });

  it('limita el listado sin generar un correo distinto por cada clase', () => {
    const html = courseUpdateTemplate({
      ...data,
      lessons: Array.from({ length: 30 }, (_, index) => ({
        id: String(index),
        title: `Clase ${index}`,
        moduleTitle: 'Módulo',
      })),
    });
    expect(html.match(/<li>/g)).toHaveLength(20);
    expect(html).toContain('10 clases más');
  });

  it('envía con Brevo reutilizando la clave de idempotencia y la ruta real del frontend', async () => {
    const request = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ messageId: 'message' }), { status: 201 }),
      );
    const service = new NotificationsEmailService(
      new ConfigService({
        BREVO_API_KEY: 'fake-key',
        BREVO_SENDER_EMAIL: 'sender@example.invalid',
        FRONTEND_ORIGIN: 'https://example.invalid',
      }),
    );
    await expect(
      service.sendCourseUpdate('student@example.invalid', data, 'unique-id'),
    ).resolves.toEqual({ messageId: 'message' });
    const requestBody = request.mock.calls[0][1]?.body;
    if (typeof requestBody !== 'string')
      throw new Error('El correo debe enviarse como JSON.');
    const body = JSON.parse(requestBody) as {
      headers: { IdempotencyKey: string };
      htmlContent: string;
      to: Array<{ email: string }>;
    };
    expect(body.headers.IdempotencyKey).toBe('unique-id');
    expect(body.htmlContent).toContain(
      'https://example.invalid/dashboard/cursos',
    );
    expect(body.to).toEqual([
      { email: 'student@example.invalid', name: '<Alumno>' },
    ]);
    expect(request.mock.calls[0][1]?.signal).toBeDefined();
  });

  it('reconoce un envío que Brevo ya aceptó antes de un reinicio', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'duplicate_parameter',
          message: 'Email for the idempotency key has already been processed',
        }),
        { status: 400 },
      ),
    );
    const service = new NotificationsEmailService(
      new ConfigService({
        BREVO_API_KEY: 'fake-key',
        BREVO_SENDER_EMAIL: 'sender@example.invalid',
        FRONTEND_ORIGIN: 'https://example.invalid',
      }),
    );
    await expect(
      service.sendCourseUpdate('student@example.invalid', data, 'unique-id'),
    ).resolves.toEqual({ messageId: 'deduplicated:unique-id' });
  });
});
