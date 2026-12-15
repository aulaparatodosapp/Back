import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import type { Repository } from 'typeorm';
import { normalizeNationalPhone } from './phone-countries';
import { User, UserRole } from './user.entity';
import type { ListStudentsDto } from './list-students.dto';

type ProfileData = {
  name?: string;
  lastName?: string;
  email?: string;
  phoneCountryCode?: string;
  phone?: string;
  birthDate?: string;
};

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  findByEmail(email: string) {
    return this.usersRepository.findOneBy({
      email: email.trim().toLowerCase(),
    });
  }

  findByEmailForLogin(email: string) {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', {
        email: email.trim().toLowerCase(),
      })
      .getOne();
  }

  findByGoogleId(googleId: string) {
    return this.usersRepository.findOneBy({ googleId });
  }

  findByIdForPasswordReset(id: string) {
    return this.usersRepository.findOne({
      where: { id },
      select: { id: true, name: true, email: true, passwordHash: true },
    });
  }

  async create(data: {
    name: string;
    lastName?: string;
    email: string;
    phoneCountryCode?: string;
    phone?: string;
    birthDate?: string;
    passwordHash?: string;
    googleId?: string;
  }) {
    const user = this.usersRepository.create({
      ...data,
      phone:
        data.phone === undefined
          ? undefined
          : normalizeNationalPhone(data.phone),
      email: data.email.trim().toLowerCase(),
    });
    const saved = await this.usersRepository.save(user);

    return this.toPublicUser(saved);
  }

  async completeProfile(userId: string, data: ProfileData) {
    const user = await this.usersRepository.findOneBy({ id: userId });

    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const changes: ProfileData = {};

    if (data.name !== undefined) changes.name = data.name;
    if (data.lastName !== undefined) changes.lastName = data.lastName;
    if (data.email !== undefined) {
      changes.email = data.email.trim().toLowerCase();
    }
    if (data.phoneCountryCode !== undefined) {
      changes.phoneCountryCode = data.phoneCountryCode;
    }
    if (data.phone !== undefined) {
      changes.phone = normalizeNationalPhone(data.phone);
    }
    if (data.birthDate !== undefined) changes.birthDate = data.birthDate;

    if (Object.keys(changes).length > 0) {
      try {
        await this.usersRepository.update({ id: userId }, changes);
      } catch (error) {
        if (
          error instanceof QueryFailedError &&
          (error.driverError as { code?: string }).code === '23505'
        ) {
          throw new ConflictException('El correo ya está registrado');
        }

        throw error;
      }
    }

    return this.getById(userId);
  }

  private toPublicUser(user: User) {
    return {
      id: user.id,
      name: user.name,
      lastName: user.lastName ?? null,
      email: user.email,
      role: user.role,
      phoneCountryCode: user.phoneCountryCode ?? null,
      phone: user.phone ?? null,
      birthDate: user.birthDate ?? null,
    };
  }

  findById(id: string) {
    return this.usersRepository.findOneBy({ id });
  }

  async getById(id: string) {
    const user = await this.findById(id);

    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return this.toPublicUser(user);
  }

  async listStudents({ page, limit, search }: ListStudentsDto) {
    const query = this.usersRepository
      .createQueryBuilder('user')
      .where('user.role = :role', { role: UserRole.ALUMNO });

    const term = search?.trim();

    if (term) {
      // Los comodines de LIKE que escriba el usuario se buscan como texto
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      query.andWhere(
        `(user.name ILIKE :pattern OR user.lastName ILIKE :pattern
          OR user.email ILIKE :pattern
          OR CONCAT(user.name, ' ', user.lastName) ILIKE :pattern)`,
        { pattern },
      );
    }

    const [users, total] = await query
      .orderBy('user.name', 'ASC')
      .addOrderBy('user.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      data: users.map((user) => this.toPublicUser(user)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async updateRole(id: string, role: UserRole) {
    const result = await this.usersRepository.update({ id }, { role });

    if (result.affected === 0) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return this.getById(id);
  }
}
