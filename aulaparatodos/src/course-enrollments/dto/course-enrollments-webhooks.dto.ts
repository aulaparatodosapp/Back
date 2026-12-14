import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';
import { CourseApprovalStatus } from '../entities/course-enrollment.entity';
import { ModuleAccessStatus } from '../entities/module-access.entity';

export class WebhookModuleAccessDto {
  @ApiProperty({ description: 'UUID del estudiante', format: 'uuid' })
  @IsUUID('4', { message: 'El userId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El userId es obligatorio' })
  userId!: string;

  @ApiProperty({ description: 'UUID del curso', format: 'uuid' })
  @IsUUID('4', { message: 'El courseId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El courseId es obligatorio' })
  courseId!: string;

  @ApiPropertyOptional({ description: 'UUID del módulo específico (si se omite, se aplica a todos los módulos del curso)', format: 'uuid' })
  @IsOptional()
  @IsUUID('4', { message: 'El moduleId debe ser un UUID válido' })
  moduleId?: string;

  @ApiPropertyOptional({ description: 'Estado de acceso al módulo (por defecto pending)', enum: ModuleAccessStatus, default: ModuleAccessStatus.PENDING, example: ModuleAccessStatus.PENDING })
  @IsOptional()
  @IsEnum(ModuleAccessStatus, { message: 'El estado de acceso debe ser pending, approved o rejected' })
  status?: ModuleAccessStatus;
}

export class WebhookCourseStatusDto {
  @ApiProperty({ description: 'UUID del estudiante', format: 'uuid' })
  @IsUUID('4', { message: 'El userId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El userId es obligatorio' })
  userId!: string;

  @ApiProperty({ description: 'UUID del curso', format: 'uuid' })
  @IsUUID('4', { message: 'El courseId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El courseId es obligatorio' })
  courseId!: string;

  @ApiProperty({ description: 'Estado académico. La aprobación es definitiva y la nota se calcula automáticamente.', enum: CourseApprovalStatus, example: CourseApprovalStatus.APPROVED })
  @IsEnum(CourseApprovalStatus, { message: 'El estado del curso debe ser in_progress, approved o failed' })
  courseStatus!: CourseApprovalStatus;
}
