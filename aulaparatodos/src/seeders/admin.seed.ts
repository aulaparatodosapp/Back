import * as bcrypt from 'bcrypt';
import { isEmail } from 'class-validator';
import { QueryFailedError } from 'typeorm';
import type { Repository } from 'typeorm';
import { User, UserRole } from '../users/user.entity';

interface AdminCredentials {
  email: string;
  password: string;
}

export async function seedAdminAccount(
  usersRepository: Repository<User>,
  credentials: AdminCredentials,
) {
  const email = credentials.email.trim().toLowerCase();
  const password = credentials.password;

  if (!isEmail(email)) {
    throw new Error('ADMIN_EMAIL debe ser un correo válido');
  }
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error(
      'ADMIN_PASSWORD debe tener al menos 8 caracteres y hasta 72 bytes',
    );
  }

  const findAdmin = () =>
    usersRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();

  const existingResult = async (user: User) => {
    if (
      user.role !== UserRole.ADMINISTRADOR ||
      !user.passwordHash ||
      !(await bcrypt.compare(password, user.passwordHash))
    ) {
      throw new Error(
        'ADMIN_EMAIL ya pertenece a una cuenta con otro rol o contraseña. No se modificó esa cuenta.',
      );
    }
    return { id: user.id, email: user.email, role: user.role, created: false };
  };

  const existing = await findAdmin();
  if (existing) return existingResult(existing);

  const user = usersRepository.create({
    name: 'Administrador',
    email,
    role: UserRole.ADMINISTRADOR,
    passwordHash: await bcrypt.hash(password, 12),
  });

  try {
    const saved = await usersRepository.save(user);
    return {
      id: saved.id,
      email: saved.email,
      role: saved.role,
      created: true,
    };
  } catch (error) {
    if (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string }).code === '23505'
    ) {
      const concurrent = await findAdmin();
      if (concurrent) return existingResult(concurrent);
    }
    throw error;
  }
}
