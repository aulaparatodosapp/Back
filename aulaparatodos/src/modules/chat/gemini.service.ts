import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: object };
  // Gemini exige devolver intacta la firma que acompaña a sus llamadas
  thoughtSignature?: string;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export const UNAVAILABLE =
  'El asistente no está disponible en este momento. Probá más tarde.';

@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);

  constructor(private readonly config: ConfigService) {}

  /**
   * El modelo configurado y los de respaldo, en orden. Cada modelo tiene su
   * propia cuota, así que el respaldo debe ser otro y no un alias del mismo.
   */
  models(): string[] {
    const primary =
      this.config.get<string>('GEMINI_MODEL') || 'gemini-flash-lite-latest';
    return [
      ...new Set([
        primary,
        'gemini-flash-lite-latest',
        'gemini-3.1-flash-lite',
      ]),
    ];
  }

  async generate(
    model: string,
    body: {
      systemInstruction: { parts: GeminiPart[] };
      contents: GeminiContent[];
      tools: object[];
    },
  ): Promise<GeminiContent> {
    const key = this.config.get<string>('GEMINI_API_KEY');
    if (!key) {
      this.logger.warn('Falta configurar GEMINI_API_KEY');
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch (error) {
      this.logger.error(
        `No se pudo contactar a Gemini (${model}): ${String(error)}`,
      );
      throw new ServiceUnavailableException(UNAVAILABLE);
    }

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      this.logger.error(
        `Gemini (${model}) respondió ${response.status}: ${detail}`,
      );
      throw new ServiceUnavailableException(UNAVAILABLE);
    }

    const data = (await response.json()) as {
      candidates?: { content?: GeminiContent }[];
    };
    const content = data.candidates?.[0]?.content;
    if (!content?.parts?.length) {
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
    return content;
  }
}
