import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as bcrypt from 'bcrypt';
import { QueryFailedError } from 'typeorm';
import type { Repository } from 'typeorm';
import { User, UserRole } from '../users/user.entity';
import { seedAdminAccount } from './admin.seed';

const credentials = {
  email: 'admin@example.invalid',
  password: 'ClaveAdmin123!',
};

describe('Administrador inicial', () => {
  let storedUser: User | null;
  let repository: Repository<User>;
  let getOne: ReturnType<typeof jest.fn<() => Promise<User | null>>>;
  let save: ReturnType<typeof jest.fn<(user: User) => Promise<User>>>;

  beforeEach(() => {
    storedUser = null;
    getOne = jest.fn(() => Promise.resolve(storedUser));
    save = jest.fn((user: User) => {
      storedUser = Object.assign(user, { id: 'admin-id' });
      return Promise.resolve(storedUser);
    });
    const query = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne,
    };
    repository = {
      createQueryBuilder: jest.fn(() => query),
      create: jest.fn((data: Partial<User>) => Object.assign(new User(), data)),
      save,
    } as unknown as Repository<User>;
  });

  it('crea un administrador con bcrypt y normaliza el correo', async () => {
    const result = await seedAdminAccount(repository, {
      ...credentials,
      email: ' ADMIN@EXAMPLE.INVALID ',
    });

    expect(result).toEqual({
      id: 'admin-id',
      email: credentials.email,
      role: 'admin',
      created: true,
    });
    const saved = save.mock.calls[0][0];
    expect(saved.role).toBe(UserRole.ADMINISTRADOR);
    expect(saved.passwordHash).not.toBe(credentials.password);
    expect(bcrypt.getRounds(saved.passwordHash!)).toBe(12);
    expect(
      await bcrypt.compare(credentials.password, saved.passwordHash!),
    ).toBe(true);
    expect(saved).not.toHaveProperty('password');
    expect(saved).not.toHaveProperty('confirmPassword');
    expect(result).not.toHaveProperty('passwordHash');
  });

  it('permite repetir el seed sin duplicar ni sobrescribir la cuenta', async () => {
    await seedAdminAccount(repository, credentials);
    const initialHash = save.mock.calls[0][0].passwordHash;

    expect(await seedAdminAccount(repository, credentials)).toMatchObject({
      id: 'admin-id',
      role: 'admin',
      created: false,
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].passwordHash).toBe(initialHash);
  });

  it.each(['student', 'different-password', 'google-only'])(
    'conserva la cuenta existente si hay un conflicto: %s',
    async (conflict) => {
      const existing = Object.assign(new User(), {
        id: 'existing-id',
        email: credentials.email,
        role: conflict === 'student' ? UserRole.ALUMNO : UserRole.ADMINISTRADOR,
        passwordHash:
          conflict === 'google-only'
            ? null
            : await bcrypt.hash(
                conflict === 'different-password'
                  ? 'OtraClave123!'
                  : credentials.password,
                4,
              ),
      });
      storedUser = existing;
      const before = { ...existing };

      await expect(seedAdminAccount(repository, credentials)).rejects.toThrow(
        'No se modificó esa cuenta',
      );
      expect(existing).toEqual(before);
      expect(save).not.toHaveBeenCalled();
    },
  );

  it('tolera dos ejecuciones simultáneas con las mismas credenciales', async () => {
    const existing = Object.assign(new User(), {
      id: 'concurrent-id',
      email: credentials.email,
      role: UserRole.ADMINISTRADOR,
      passwordHash: await bcrypt.hash(credentials.password, 4),
    });
    getOne.mockResolvedValueOnce(null).mockResolvedValueOnce(existing);
    save.mockRejectedValueOnce(
      new QueryFailedError(
        'INSERT users',
        [],
        Object.assign(new Error('Correo duplicado'), { code: '23505' }),
      ),
    );

    expect(await seedAdminAccount(repository, credentials)).toEqual({
      id: existing.id,
      email: credentials.email,
      role: 'admin',
      created: false,
    });
  });

  it.each([
    { ...credentials, email: 'correo-invalido' },
    { ...credentials, password: 'corta' },
    { ...credentials, password: 'á'.repeat(37) },
  ])(
    'rechaza credenciales inválidas antes de consultar usuarios: %j',
    async (data) => {
      await expect(seedAdminAccount(repository, data)).rejects.toThrow();
      expect(getOne).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    },
  );

  it('propaga otros errores sin intentar modificar cuentas existentes', async () => {
    const error = new Error('Fallo de escritura');
    save.mockRejectedValueOnce(error);

    await expect(seedAdminAccount(repository, credentials)).rejects.toBe(error);
    expect(getOne).toHaveBeenCalledTimes(1);
  });
});
