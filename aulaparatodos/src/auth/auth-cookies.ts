import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request } from 'express';

export const SESSION_COOKIE_NAME = 'access_token';
export const GOOGLE_OAUTH_COOKIE_NAME = 'google_oauth';
export const SESSION_TTL_SECONDS = 2 * 60 * 60;
export const GOOGLE_OAUTH_TTL_SECONDS = 10 * 60;

export function readAuthCookie(
  request: Request,
  name: string,
): string | undefined {
  const cookies = request.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[name];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function frontendOrigin(config: ConfigService): string {
  const value = config.get<string>('FRONTEND_ORIGIN')?.trim();

  try {
    const url = new URL(value ?? '');
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error('Origen inválido');
    }
    return url.origin;
  } catch {
    throw new ServiceUnavailableException(
      'FRONTEND_ORIGIN no está configurado correctamente',
    );
  }
}

export function sessionCookieOptions(config: ConfigService): CookieOptions {
  const callback = config.get<string>('GOOGLE_CALLBACK_URL')?.trim();
  const secureSetting = config.get<string>('COOKIE_SECURE');
  const sameSiteSetting = config.get<string>('COOKIE_SAME_SITE');
  let secure = callback
    ? new URL(callback).protocol === 'https:'
    : config.get<string>('NODE_ENV') === 'production';

  if (secureSetting !== undefined) {
    if (!['true', 'false'].includes(secureSetting)) {
      throw new ServiceUnavailableException(
        'COOKIE_SECURE debe ser true o false',
      );
    }
    secure = secureSetting === 'true';
  }

  const crossSite = callback
    ? new URL(frontendOrigin(config)).hostname !== new URL(callback).hostname
    : false;
  const sameSite = sameSiteSetting ?? (crossSite ? 'none' : 'lax');

  if (
    !['lax', 'strict', 'none'].includes(sameSite) ||
    (sameSite === 'none' && !secure)
  ) {
    throw new ServiceUnavailableException(
      'Configuración de cookies incompatible con el origen del frontend',
    );
  }

  return {
    httpOnly: true,
    secure,
    sameSite: sameSite as 'lax' | 'strict' | 'none',
    path: '/',
  };
}

export function googleOAuthCookieOptions(config: ConfigService): CookieOptions {
  return {
    ...sessionCookieOptions(config),
    sameSite: 'lax',
    path: '/auth/google/callback',
  };
}
