import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { ListStudentsDto } from '../users/list-students.dto';
import { PremiumAccessService } from '../donations/premium-access.service';
import { Roles } from './decorators/roles.decorator';
import { CompleteProfileDto, UpdateRoleDto } from './dtos/auth-dto';
import { JwtAuthGuard } from './guards/jwt-auth/jwt-auth.guard';
import type { AuthenticatedRequest } from './guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from './guards/roles/roles.guard';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class ProfileController {
  constructor(
    private readonly usersService: UsersService,
    private readonly premiumAccessService: PremiumAccessService,
  ) {}

  // El frontend usa hasPremiumAccess para saber si mostrar las clases premium
  private async withPremiumAccess<T extends { id: string }>(user: T) {
    return {
      ...user,
      hasPremiumAccess: await this.premiumAccessService.hasPremiumAccess(
        user.id,
      ),
    };
  }

  @Get('me')
  async getProfile(@Req() request: AuthenticatedRequest) {
    return this.withPremiumAccess(
      await this.usersService.getById(request.user.sub),
    );
  }

  @Patch('me')
  async completeProfile(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CompleteProfileDto,
  ) {
    return this.withPremiumAccess(
      await this.usersService.completeProfile(request.user.sub, dto),
    );
  }

  // Va antes de admin/:id para que "students" no se interprete como un id
  @Get('admin/students')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  async listStudents(@Query() filters: ListStudentsDto) {
    const { data, meta } = await this.usersService.listStudents(filters);
    const premiumIds = await this.premiumAccessService.findPremiumStudentIds(
      data.map((student) => student.id),
    );

    return {
      data: data.map((student) => ({
        ...student,
        hasPremiumAccess: premiumIds.has(student.id),
      })),
      meta,
    };
  }

  @Get('admin/:id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  getUser(@Param('id', ParseUUIDPipe) id: string) {
    return this.usersService.getById(id);
  }

  @Patch('admin/:id/role')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  updateRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
  ) {
    return this.usersService.updateRole(id, dto.role);
  }
}
