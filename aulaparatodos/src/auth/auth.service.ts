import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ForgotPasswordDto,
  GoogleLoginDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dtos/auth-dto';
import { Session } from './session.entity';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { OAuth2Client } from 'google-auth-library';
import { IsNull, QueryFailedError } from 'typeorm';
import type { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { isUUID } from 'class-validator';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { NotificationsEmailService } from '../notifications-email/notifications-email.service';
import { UsersService } from '../users/users.service';
import { User } from '../users/user.entity';

const SESSION_TTL_SECONDS = 2 * 60 * 60;
const PASSWORD_RESET_TTL_SECONDS = 15 * 60;
const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;
const PASSWORD_RESET_REQUEST_LIMIT = 1000;
const PASSWORD_RESET_PURPOSE = 'password-reset';
const PASSWORD_RESET_ISSUER = 'aula-para-todos';
const PASSWORD_RESET_ERROR =
  'El enlace de recuperación es inválido, venció o ya fue utilizado';

export interface LoginMetadata {
  ip: string;
  userAgent: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly passwordResetRequests = new Map<string, number>();

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly googleClient: OAuth2Client,
    private readonly notificationsEmailService: NotificationsEmailService,

    @InjectRepository(Session)
    private readonly sessionsRepository: Repository<Session>,
  ) {}

  async register(dto: RegisterDto) {
    if (dto.password !== dto.confirmPassword) {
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
      const createdUser = await this.usersService.create({
        name: dto.name,
        lastName: dto.lastName,
        email: dto.email,
        phoneCountryCode: dto.phoneCountryCode,
        phone: dto.phone,
        birthDate: dto.birthDate,
        passwordHash,
      });

      void this.notificationsEmailService.sendUserRegister(createdUser.email, {
        userName: createdUser.name,
      });

      return createdUser;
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

  async login(dto: LoginDto, meta?: LoginMetadata) {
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

    const tokenResponse = await this.createSessionToken(
      user.id,
      user.passwordHash,
    );
    void this.notificationsEmailService.sendLoginAlert(user.email, {
      userName: user.name,
      ip: meta?.ip,
      userAgent: meta?.userAgent,
    });

    return tokenResponse;
  }

  async googleLogin(dto: GoogleLoginDto, meta?: LoginMetadata) {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID')?.trim();

    if (!clientId) {
      throw new ServiceUnavailableException(
        'El inicio de sesión con Google todavía no está configurado',
      );
    }

    const ticket = await this.googleClient
      .verifyIdToken({ idToken: dto.idToken, audience: clientId })
      .catch(() => {
        throw new UnauthorizedException('Credencial de Google inválida');
      });
    const payload = ticket.getPayload();

    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
      throw new UnauthorizedException('Cuenta de Google no verificada');
    }

    const existingUser = await this.usersService.findByGoogleId(payload.sub);

    if (existingUser) {
      const tokenResponse = await this.createSessionToken(existingUser.id);
      void this.notificationsEmailService.sendLoginAlert(existingUser.email, {
        userName: existingUser.name,
        ip: meta?.ip,
        userAgent: meta?.userAgent,
      });
      return tokenResponse;
    }

    const sameEmail = await this.usersService.findByEmail(payload.email);

    if (sameEmail) {
      if (sameEmail.googleId === payload.sub) {
        const tokenResponse = await this.createSessionToken(sameEmail.id);
        void this.notificationsEmailService.sendLoginAlert(sameEmail.email, {
          userName: sameEmail.name,
          ip: meta?.ip,
          userAgent: meta?.userAgent,
        });
        return tokenResponse;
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

      const tokenResponse = await this.createSessionToken(createdUser.id);
      void this.notificationsEmailService.sendUserRegister(createdUser.email, {
        userName: createdUser.name,
      });
      return tokenResponse;
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === '23505'
      ) {
        const concurrentUser = await this.usersService.findByGoogleId(
          payload.sub,
        );

        if (concurrentUser) {
          const tokenResponse = await this.createSessionToken(
            concurrentUser.id,
          );
          void this.notificationsEmailService.sendLoginAlert(
            concurrentUser.email,
            {
              userName: concurrentUser.name,
              ip: meta?.ip,
              userAgent: meta?.userAgent,
            },
          );
          return tokenResponse;
        }

        throw new ConflictException(
          'Iniciá sesión con tu cuenta existente para vincular Google',
        );
      }

      throw error;
    }
  }

  forgotPassword(dto: ForgotPasswordDto): { message: string } {
    const response = {
      message:
        'Si existe una cuenta con contraseña asociada a ese correo, recibirás un enlace para restablecerla.',
    };
    const email = dto.email.trim().toLowerCase();

    if (!this.acceptPasswordResetRequest(email)) return response;

    // La respuesta no espera la consulta ni el envío, para no revelar si existe la cuenta.
    void this.sendPasswordResetEmail(email).catch(() => {
      this.logger.error('No se pudo preparar el correo de recuperación');
    });

    return response;
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    if (dto.password !== dto.confirmPassword) {
      throw new BadRequestException('Las contraseñas no coinciden');
    }
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException(
        'La contraseña no puede superar los 72 bytes',
      );
    }

    let payload: Record<string, unknown>;
    try {
      payload = await this.jwtService.verifyAsync<Record<string, unknown>>(
        dto.token,
        {
          algorithms: ['HS256'],
          audience: PASSWORD_RESET_PURPOSE,
          issuer: PASSWORD_RESET_ISSUER,
        },
      );
    } catch {
      throw new BadRequestException(PASSWORD_RESET_ERROR);
    }

    if (
      payload.purpose !== PASSWORD_RESET_PURPOSE ||
      typeof payload.sub !== 'string' ||
      !isUUID(payload.sub) ||
      typeof payload.exp !== 'number' ||
      typeof payload.fingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/.test(payload.fingerprint)
    ) {
      throw new BadRequestException(PASSWORD_RESET_ERROR);
    }

    const user = await this.usersService.findByIdForPasswordReset(payload.sub);
    if (
      !user?.passwordHash ||
      !timingSafeEqual(
        Buffer.from(payload.fingerprint, 'hex'),
        Buffer.from(this.passwordResetFingerprint(user), 'hex'),
      )
    ) {
      throw new BadRequestException(PASSWORD_RESET_ERROR);
    }

    const previousPasswordHash = user.passwordHash;
    const passwordHash = await bcrypt.hash(dto.password, 12);
    await this.sessionsRepository.manager.transaction(async (manager) => {
      // El cambio condicional impide reutilizar el enlace en solicitudes simultáneas.
      const result = await manager.getRepository(User).update(
        {
          id: user.id,
          email: user.email,
          passwordHash: previousPasswordHash,
        },
        { passwordHash },
      );
      if (result.affected !== 1) {
        throw new BadRequestException(PASSWORD_RESET_ERROR);
      }

      await manager
        .getRepository(Session)
        .update(
          { userId: user.id, revokedAt: IsNull() },
          { revokedAt: new Date() },
        );
    });

    void this.notificationsEmailService
      .sendPasswordChanged(user.email, { userName: user.name })
      .catch(() => {
        this.logger.error('No se pudo enviar el aviso de cambio de contraseña');
      });

    return {
      message:
        'La contraseña se actualizó. Iniciá sesión con la nueva contraseña.',
    };
  }

  private acceptPasswordResetRequest(email: string): boolean {
    const now = Date.now();
    if ((this.passwordResetRequests.get(email) ?? 0) > now) return false;

    for (const [key, expiresAt] of this.passwordResetRequests) {
      if (expiresAt <= now) this.passwordResetRequests.delete(key);
    }
    if (this.passwordResetRequests.size >= PASSWORD_RESET_REQUEST_LIMIT) {
      for (const oldest of this.passwordResetRequests.keys()) {
        this.passwordResetRequests.delete(oldest);
        break;
      }
    }
    this.passwordResetRequests.set(email, now + PASSWORD_RESET_COOLDOWN_MS);
    return true;
  }

  private passwordResetFingerprint(
    user: Pick<User, 'id' | 'email' | 'passwordHash'>,
  ): string {
    return createHmac(
      'sha256',
      this.configService.getOrThrow<string>('JWT_SECRET'),
    )
      .update(
        JSON.stringify([
          PASSWORD_RESET_PURPOSE,
          user.id,
          user.email,
          user.passwordHash,
        ]),
      )
      .digest('hex');
  }

  private async sendPasswordResetEmail(email: string): Promise<void> {
    const user = await this.usersService.findByEmailForLogin(email);
    if (!user?.passwordHash) return;

    const token = await this.jwtService.signAsync(
      {
        sub: user.id,
        purpose: PASSWORD_RESET_PURPOSE,
        fingerprint: this.passwordResetFingerprint(user),
      },
      {
        expiresIn: PASSWORD_RESET_TTL_SECONDS,
        audience: PASSWORD_RESET_PURPOSE,
        issuer: PASSWORD_RESET_ISSUER,
        jwtid: randomBytes(32).toString('hex'),
      },
    );
    const frontendUrl =
      this.configService.get<string>('FRONTEND_ORIGIN')?.trim() ||
      this.configService.getOrThrow<string>('FRONTEND_URL').trim();
    const resetUrl = new URL('/reset-password', frontendUrl);
    const isLocalFrontend = ['localhost', '127.0.0.1', '[::1]'].includes(
      resetUrl.hostname,
    );
    if (
      resetUrl.protocol !== 'https:' &&
      !(resetUrl.protocol === 'http:' && isLocalFrontend)
    ) {
      throw new Error('La URL de recuperación debe usar HTTPS o localhost');
    }
    resetUrl.searchParams.set('token', token);

    await this.notificationsEmailService.sendPasswordReset(user.email, {
      userName: user.name,
      resetUrl: resetUrl.toString(),
      expiresInMinutes: PASSWORD_RESET_TTL_SECONDS / 60,
    });
  }

  async logout(userId: string, sessionId: string): Promise<void> {
    await this.sessionsRepository.update(
      { id: sessionId, userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  private async createSessionToken(
    userId: string,
    expectedPasswordHash?: string,
  ) {
    const createSession = (repository: Repository<Session>) =>
      repository.save(
        repository.create({
          userId,
          expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
          revokedAt: null,
        }),
      );
    const session =
      expectedPasswordHash === undefined
        ? await createSession(this.sessionsRepository)
        : await this.sessionsRepository.manager.transaction(async (manager) => {
            const user = await manager.getRepository(User).findOne({
              where: { id: userId, passwordHash: expectedPasswordHash },
              select: { id: true },
              lock: { mode: 'pessimistic_read' },
            });
            if (!user)
              throw new UnauthorizedException('Credenciales inválidas');
            return createSession(manager.getRepository(Session));
          });
    const accessToken = await this.jwtService.signAsync(
      { sub: userId, sid: session.id },
      { expiresIn: SESSION_TTL_SECONDS },
    );

    return { access_token: accessToken };
  }
}
