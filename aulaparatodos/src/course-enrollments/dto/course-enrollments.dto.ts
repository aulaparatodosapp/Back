import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsUUID, Min } from 'class-validator';
import { CourseApprovalStatus, EnrollmentStatus } from '../entities/course-enrollment.entity';
import { ModuleAccessStatus } from '../entities/module-access.entity';

export class CreateCourseEnrollmentDto {
  @ApiProperty({ description: 'UUID del curso al que se inscribe el usuario', format: 'uuid' })
  @IsUUID('4', { message: 'El courseId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El courseId es obligatorio' })
  courseId!: string;

  @ApiPropertyOptional({ description: 'UUID del usuario a inscribir (solo administradores; para alumnos se toma del JWT)', format: 'uuid' })
  @IsOptional()
  @IsUUID('4', { message: 'El userId debe ser un UUID válido' })
  userId?: string;

  @ApiPropertyOptional({ description: 'UUID del módulo específico; si se omite, se solicitan todos los módulos en estado pending', format: 'uuid' })
  @IsOptional()
  @IsUUID('4', { message: 'El moduleId debe ser un UUID válido' })
  moduleId?: string;
}

export class UpdateCourseEnrollmentDto {
  @ApiProperty({ description: 'Nuevo estado general de la inscripción', enum: EnrollmentStatus, example: EnrollmentStatus.APPROVED })
  @IsEnum(EnrollmentStatus, { message: 'El estado debe ser pending, approved, rejected o canceled' })
  status!: EnrollmentStatus;
}

export class UpdateModuleAccessDto {
  @ApiProperty({ description: 'Estado de acceso al módulo controlado por el administrador', enum: ModuleAccessStatus, example: ModuleAccessStatus.APPROVED })
  @IsEnum(ModuleAccessStatus, { message: 'El estado de acceso debe ser pending, approved o rejected' })
  status!: ModuleAccessStatus;
}

export class UpdateCourseStatusDto {
  @ApiProperty({ description: 'Estado académico. Al aprobar, la nota final se calcula automáticamente y la aprobación es definitiva.', enum: CourseApprovalStatus, example: CourseApprovalStatus.APPROVED })
  @IsEnum(CourseApprovalStatus, { message: 'El estado del curso debe ser in_progress, approved o failed' })
  courseStatus!: CourseApprovalStatus;
}

export class FilterCourseEnrollmentsDto {
  @ApiPropertyOptional({ description: 'Número de página', example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página debe ser un número entero' })
  @Min(1, { message: 'La página debe ser mayor o igual a 1' })
  page: number = 1;

  @ApiPropertyOptional({ description: 'Cantidad de inscripciones por página', example: 10, default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El límite debe ser un número entero' })
  @Min(1, { message: 'El límite debe ser mayor o igual a 1' })
  limit: number = 10;

  @ApiPropertyOptional({ description: 'Filtrar por UUID de curso', format: 'uuid' })
  @IsOptional()
  @IsUUID('4', { message: 'El courseId debe ser un UUID válido' })
  courseId?: string;

  @ApiPropertyOptional({ description: 'Filtrar por UUID de usuario', format: 'uuid' })
  @IsOptional()
  @IsUUID('4', { message: 'El userId debe ser un UUID válido' })
  userId?: string;

  @ApiPropertyOptional({ description: 'Filtrar por estado de inscripción', enum: EnrollmentStatus, example: EnrollmentStatus.PENDING })
  @IsOptional()
  @IsEnum(EnrollmentStatus, { message: 'El estado debe ser pending, approved, rejected o canceled' })
  status?: EnrollmentStatus;

  @ApiPropertyOptional({ description: 'Filtrar por estado de aprobación del curso', enum: CourseApprovalStatus, example: CourseApprovalStatus.APPROVED })
  @IsOptional()
  @IsEnum(CourseApprovalStatus, { message: 'El estado del curso debe ser in_progress, approved o failed' })
  courseStatus?: CourseApprovalStatus;
}

