import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { GoogleLoginDto, LoginDto, RegisterDto } from './dtos/auth-dto';
import { Session } from './session.entity';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { IsNull, QueryFailedError } from 'typeorm';
import type { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import type { User } from '../users/user.entity';
import {
  frontendOrigin,
  GOOGLE_OAUTH_TTL_SECONDS,
  SESSION_TTL_SECONDS,
} from './auth-cookies';

interface GoogleOAuthTransaction {
  purpose: 'google-oauth';
  state: string;
  nonce: string;
  codeVerifier: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly googleClient: OAuth2Client,

    @InjectRepository(Session)
    private readonly sessionsRepository: Repository<Session>,
  ) {}

  async register(dto: RegisterDto) {
    if (
      dto.confirmPassword !== undefined &&
      dto.password !== dto.confirmPassword
    ) {
      throw new BadRequestException('Las contraseñas no coinciden');
    }

    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException(
        'La contraseña no puede superar los 72 bytes',
      );
    }

    const existingUser = await this.usersService.findByEmail(dto.email);

    if (existingUser) {
      throw new ConflictException('El correo ya está registrado');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    try {
      return await this.usersService.create({
        name: dto.name,
        lastName: dto.lastName,
        email: dto.email,
        phoneCountryCode: dto.phoneCountryCode,
        phone: dto.phone,
        birthDate: dto.birthDate,
        passwordHash,
      });
    } catch (error) {
      if (error instanceof QueryFailedError) {
        const databaseError = error.driverError as {
          code?: string;
        };

        if (databaseError.code === '23505') {
          throw new ConflictException('El correo ya está registrado');
        }
      }

      throw error;
    }
  }

  async login(dto: LoginDto) {
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const user = await this.usersService.findByEmailForLogin(dto.email);

    if (!user?.passwordHash) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const matches = await bcrypt.compare(dto.password, user.passwordHash);

    if (!matches) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const session = await this.createSessionToken(user.id);
    return {
      ...session,
      token: session.access_token,
      user: this.frontendUser(user),
    };
  }

  async startGoogleLogin() {
    this.googleOAuthConfig();
    const state = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const transactionToken = await this.jwtService.signAsync(
      { purpose: 'google-oauth', state, nonce, codeVerifier },
      { expiresIn: GOOGLE_OAUTH_TTL_SECONDS, audience: 'google-oauth' },
    );

    return {
      transactionToken,
      url: this.googleClient.generateAuthUrl({
        scope: ['openid', 'email', 'profile'],
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: CodeChallengeMethod.S256,
        prompt: 'select_account',
      }),
    };
  }

  async verifyGoogleTransaction(state: unknown, cookie: string | undefined) {
    if (typeof state !== 'string' || !cookie) {
      throw new UnauthorizedException('Intento de Google inválido o vencido');
    }

    try {
      const transaction = await this.jwtService.verifyAsync<
        Record<string, unknown>
      >(cookie, { audience: 'google-oauth', algorithms: ['HS256'] });
      if (
        transaction.purpose !== 'google-oauth' ||
        typeof transaction.state !== 'string' ||
        typeof transaction.nonce !== 'string' ||
        typeof transaction.codeVerifier !== 'string' ||
        state.length !== transaction.state.length ||
        !timingSafeEqual(Buffer.from(state), Buffer.from(transaction.state))
      ) {
        throw new Error('Intento inválido');
      }
      return {
        purpose: 'google-oauth' as const,
        state: transaction.state,
        nonce: transaction.nonce,
        codeVerifier: transaction.codeVerifier,
      };
    } catch {
      throw new UnauthorizedException('Intento de Google inválido o vencido');
    }
  }

  async completeGoogleLogin(
    code: unknown,
    transaction: GoogleOAuthTransaction,
  ) {
    this.googleOAuthConfig();
    if (typeof code !== 'string' || !code || code.length > 4096) {
      throw new UnauthorizedException('Código de Google inválido');
    }

    const { tokens } = await this.googleClient
      .getToken({ code, codeVerifier: transaction.codeVerifier })
      .catch(() => {
        throw new UnauthorizedException(
          'No se pudo validar el ingreso con Google',
        );
      });
    if (!tokens.id_token) {
      throw new UnauthorizedException(
        'Google no devolvió una credencial de identidad',
      );
    }
    return this.authenticateGoogleToken(tokens.id_token, transaction.nonce);
  }

  googleFrontendRedirect(error?: 'access_denied' | 'google_auth_failed') {
    const url = new URL('/auth/callback', frontendOrigin(this.configService));
    if (error) url.searchParams.set('error', error);
    return url.toString();
  }

  async getProfile(userId: string) {
    const user = await this.usersService.getById(userId);
    return { user: this.frontendUser(user) };
  }

  private frontendUser(
    user: Pick<
      User,
      | 'id'
      | 'role'
      | 'name'
      | 'lastName'
      | 'email'
      | 'phoneCountryCode'
      | 'phone'
      | 'birthDate'
    >,
  ) {
    return {
      id: user.id,
      role: user.role,
      firstName: user.name,
      lastName: user.lastName ?? '',
      email: user.email,
      telefono: [user.phoneCountryCode, user.phone].filter(Boolean).join(' '),
      fechaNacimiento: user.birthDate ?? '',
    };
  }

  googleLogin(dto: GoogleLoginDto) {
    return this.authenticateGoogleToken(dto.idToken);
  }

  private googleOAuthConfig() {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim();
    const clientSecret = this.configService
      .get<string>('GOOGLE_CLIENT_SECRET')
      ?.trim();
    const callback = this.configService
      .get<string>('GOOGLE_CALLBACK_URL')
      ?.trim();

    try {
      const url = new URL(callback ?? '');
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (
        !clientId ||
        !clientSecret ||
        (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.pathname !== '/auth/google/callback' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        throw new Error('Configuración inválida');
      }
      frontendOrigin(this.configService);
    } catch {
      throw new ServiceUnavailableException(
        'El inicio de sesión con Google todavía no está configurado',
      );
    }
  }

  private async authenticateGoogleToken(
    idToken: string,
    expectedNonce?: string,
  ) {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim();

    if (!clientId) {
      throw new ServiceUnavailableException(
        'El inicio de sesión con Google todavía no está configurado',
      );
    }

    const ticket = await this.googleClient
      .verifyIdToken({ idToken, audience: clientId })
      .catch(() => {
        throw new UnauthorizedException('Credencial de Google inválida');
      });
    const payload = ticket.getPayload();

    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      throw new UnauthorizedException('Cuenta de Google no verificada');
    }

    if (expectedNonce !== undefined && payload.nonce !== expectedNonce) {
      throw new UnauthorizedException(
        'La credencial no corresponde al intento de Google',
      );
    }

    const existingUser = await this.usersService.findByGoogleId(payload.sub);

    if (existingUser) {
      return this.createSessionToken(existingUser.id);
    }

    const sameEmail = await this.usersService.findByEmail(payload.email);

    if (sameEmail) {
      if (sameEmail.googleId === payload.sub) {
        return this.createSessionToken(sameEmail.id);
      }

      throw new ConflictException(
        'Iniciá sesión con tu cuenta existente para vincular Google',
      );
    }

    try {
      const createdUser = await this.usersService.create({
        name: Array.from(
          payload.given_name?.trim() ||
            payload.name?.trim() ||
            'Usuario de Google',
        )
          .slice(0, 100)
          .join(''),
        lastName: payload.family_name?.trim()
          ? Array.from(payload.family_name.trim()).slice(0, 100).join('')
          : undefined,
        email: payload.email,
        googleId: payload.sub,
      });

      return this.createSessionToken(createdUser.id);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23505'
      ) {
        const concurrentUser = await this.usersService.findByGoogleId(
          payload.sub,
        );

        if (concurrentUser) {
          return this.createSessionToken(concurrentUser.id);
        }

        throw new ConflictException(
          'Iniciá sesión con tu cuenta existente para vincular Google',
        );
      }

      throw error;
    }
  }

  async logout(userId: string, sessionId: string): Promise<void> {
    await this.sessionsRepository.update(
      { id: sessionId, userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  private async createSessionToken(userId: string) {
    const session = await this.sessionsRepository.save(
      this.sessionsRepository.create({
        userId,
        expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
        revokedAt: null,
      }),
    );
    const accessToken = await this.jwtService.signAsync(
      { sub: userId, sid: session.id },
      { expiresIn: SESSION_TTL_SECONDS },
    );

    return { access_token: accessToken };
  }
}
