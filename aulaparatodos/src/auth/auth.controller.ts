import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import {
  GOOGLE_OAUTH_COOKIE_NAME,
  frontendOrigin,
  GOOGLE_OAUTH_TTL_SECONDS,
  googleOAuthCookieOptions,
  readAuthCookie,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  sessionCookieOptions,
} from './auth-cookies';
import { AuthService } from './auth.service';
import { GoogleLoginDto, LoginDto, RegisterDto } from './dtos/auth-dto';
import { JwtAuthGuard } from './guards/jwt-auth/jwt-auth.guard';
import type { AuthenticatedRequest } from './guards/jwt-auth/jwt-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @HttpCode(200)
  @Post('login')
  @Header('Cache-Control', 'no-store')
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const origin = request.headers.origin;
    if (origin !== undefined && origin !== frontendOrigin(this.configService)) {
      throw new ForbiddenException('Origen de la solicitud no permitido');
    }
    const session = await this.authService.login(dto);
    if (origin !== undefined) {
      response.cookie(SESSION_COOKIE_NAME, session.access_token, {
        ...sessionCookieOptions(this.configService),
        maxAge: SESSION_TTL_SECONDS * 1000,
      });
    }
    return session;
  }

  @HttpCode(200)
  @Post('google')
  googleLogin(@Body() dto: GoogleLoginDto) {
    return this.authService.googleLogin(dto);
  }

  @Get('google')
  @Header('Cache-Control', 'no-store')
  async startGoogleLogin(@Res() response: Response) {
    const { url, transactionToken } = await this.authService.startGoogleLogin();
    response.cookie(GOOGLE_OAUTH_COOKIE_NAME, transactionToken, {
      ...googleOAuthCookieOptions(this.configService),
      maxAge: GOOGLE_OAUTH_TTL_SECONDS * 1000,
    });
    response.redirect(url);
  }

  @Get('google/callback')
  @Header('Cache-Control', 'no-store')
  async googleCallback(
    @Req() request: Request,
    @Query() query: Record<string, unknown>,
    @Res() response: Response,
  ) {
    const redirect = this.authService.googleFrontendRedirect();
    response.clearCookie(
      GOOGLE_OAUTH_COOKIE_NAME,
      googleOAuthCookieOptions(this.configService),
    );

    try {
      const transaction = await this.authService.verifyGoogleTransaction(
        query.state,
        readAuthCookie(request, GOOGLE_OAUTH_COOKIE_NAME),
      );
      if (query.error !== undefined) {
        const error =
          query.error === 'access_denied'
            ? 'access_denied'
            : 'google_auth_failed';
        response.redirect(this.authService.googleFrontendRedirect(error));
        return;
      }

      const { access_token } = await this.authService.completeGoogleLogin(
        query.code,
        transaction,
      );
      response.cookie(SESSION_COOKIE_NAME, access_token, {
        ...sessionCookieOptions(this.configService),
        maxAge: SESSION_TTL_SECONDS * 1000,
      });
      response.redirect(redirect);
    } catch {
      response.redirect(
        this.authService.googleFrontendRedirect('google_auth_failed'),
      );
    }
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  getProfile(@Req() request: AuthenticatedRequest) {
    return this.authService.getProfile(request.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @HttpCode(204)
  @Post('logout')
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.authService.logout(request.user.sub, request.user.sid);
    response.clearCookie(
      SESSION_COOKIE_NAME,
      sessionCookieOptions(this.configService),
    );
  }
}
