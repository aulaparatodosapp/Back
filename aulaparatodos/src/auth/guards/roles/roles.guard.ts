import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../../users/user.entity';
import { UsersService } from '../../../users/users.service';
import { ROLES_KEY } from '../../decorators/roles.decorator';
import type { AuthenticatedRequest } from '../jwt-auth/jwt-auth.guard';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!roles?.length) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (!request.user?.sub) {
      throw new UnauthorizedException('Token requerido');
    }

    const user = await this.usersService.findById(request.user.sub);

    if (!user) {
      throw new UnauthorizedException('Usuario no encontrado');
    }

    return roles.includes(user.role);
  }
}
