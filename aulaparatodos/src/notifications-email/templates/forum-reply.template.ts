const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

// El título y los nombres los escriben los usuarios: se escapan siempre
const escape = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ENTITIES[char]);

export interface ForumReplyPayload {
  userName: string;
  replierName: string;
  courseTitle: string;
  threadTitle: string;
  url: string;
}

export const forumReplyTemplate = (payload: ForumReplyPayload) => `
  <div style="font-family:Arial,sans-serif;color:#0f172a">
    <h2>Hola, ${escape(payload.userName)}</h2>
    <p>${escape(payload.replierName)} respondió tu pregunta
      <strong>${escape(payload.threadTitle)}</strong>
      en el foro de ${escape(payload.courseTitle)}.</p>
    <p><a href="${escape(payload.url)}">Ver la respuesta</a></p>
  </div>`;
