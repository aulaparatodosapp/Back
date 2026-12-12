import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CourseEnrollment,
  EnrollmentStatus,
} from './entities/course-enrollment.entity';
import {
  ModuleAccess,
  ModuleAccessStatus,
} from './entities/module-access.entity';
import { FilterCourseEnrollmentsDto } from './dto/course-enrollments.dto';

@Injectable()
export class CourseEnrollmentsRepository {
  constructor(
    @InjectRepository(CourseEnrollment)
    private readonly enrollmentRepo: Repository<CourseEnrollment>,
    @InjectRepository(ModuleAccess)
    private readonly moduleAccessRepo: Repository<ModuleAccess>,
  ) {}

  createEnrollment(data: Partial<CourseEnrollment>): CourseEnrollment {
    return this.enrollmentRepo.create(data);
  }

  async saveEnrollment(
    enrollment: CourseEnrollment,
  ): Promise<CourseEnrollment> {
    return await this.enrollmentRepo.save(enrollment);
  }

  async findEnrollmentById(id: string): Promise<CourseEnrollment | null> {
    return await this.enrollmentRepo.findOne({
      where: { id },
      relations: {
        user: true,
        course: true,
        moduleAccesses: {
          module: true,
        },
      },
    });
  }

  async findEnrollmentByUserAndCourse(
    userId: string,
    courseId: string,
  ): Promise<CourseEnrollment | null> {
    return await this.enrollmentRepo.findOne({
      where: { userId, courseId },
      relations: {
        user: true,
        course: true,
        moduleAccesses: {
          module: true,
        },
      },
    });
  }

  async findAllEnrollments(filters: FilterCourseEnrollmentsDto): Promise<{
    data: CourseEnrollment[];
    meta: {
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    };
  }> {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 10;

    const qb = this.enrollmentRepo
      .createQueryBuilder('enrollment')
      .leftJoinAndSelect('enrollment.user', 'user')
      .leftJoinAndSelect('enrollment.course', 'course')
      .leftJoinAndSelect('enrollment.moduleAccesses', 'moduleAccess')
      .leftJoinAndSelect('moduleAccess.module', 'module')
      .orderBy('enrollment.enrolledAt', 'DESC')
      .addOrderBy('module.orden', 'ASC');

    if (filters.courseId) {
      qb.andWhere('enrollment.courseId = :courseId', {
        courseId: filters.courseId,
      });
    }

    if (filters.userId) {
      qb.andWhere('enrollment.userId = :userId', {
        userId: filters.userId,
      });
    }

    if (filters.status) {
      qb.andWhere('enrollment.status = :status', {
        status: filters.status,
      });
    }

    if (filters.courseStatus) {
      qb.andWhere('enrollment.courseStatus = :courseStatus', {
        courseStatus: filters.courseStatus,
      });
    }

    const total = await qb.getCount();
    const data = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async removeEnrollment(enrollment: CourseEnrollment): Promise<void> {
    await this.enrollmentRepo.remove(enrollment);
  }

  createModuleAccess(data: Partial<ModuleAccess>): ModuleAccess {
    return this.moduleAccessRepo.create(data);
  }

  async saveModuleAccess(access: ModuleAccess): Promise<ModuleAccess> {
    return await this.moduleAccessRepo.save(access);
  }

  async saveModuleAccesses(accesses: ModuleAccess[]): Promise<ModuleAccess[]> {
    return await this.moduleAccessRepo.save(accesses);
  }

  async findModuleAccessById(id: string): Promise<ModuleAccess | null> {
    return await this.moduleAccessRepo.findOne({
      where: { id },
      relations: {
        enrollment: true,
        user: true,
        module: true,
      },
    });
  }

  async findModuleAccessByUserAndModule(
    userId: string,
    moduleId: string,
  ): Promise<ModuleAccess | null> {
    return await this.moduleAccessRepo.findOne({
      where: { userId, moduleId },
      relations: {
        enrollment: true,
        module: true,
      },
    });
  }

  async findModuleAccessesByEnrollment(
    enrollmentId: string,
  ): Promise<ModuleAccess[]> {
    return await this.moduleAccessRepo.find({
      where: { enrollmentId },
      relations: {
        module: true,
      },
      order: { createdAt: 'ASC' },
    });
  }

  async hasApprovedModuleAccess(
    userId: string,
    moduleId: string,
  ): Promise<boolean> {
    const count = await this.moduleAccessRepo.count({
      where: {
        userId,
        moduleId,
        status: ModuleAccessStatus.APPROVED,
        enrollment: { status: EnrollmentStatus.APPROVED },
      },
    });
    return count > 0;
  }
}
