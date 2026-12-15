import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In } from 'typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { User, UserRole } from '../users/user.entity';
import { Donation, DonationStatus } from './entities/donation.entity';

/**
 * Única fuente de verdad sobre el acceso premium.
 * Basta una donación exitosa, de cualquier importe,
 * para acceder a todas las clases premium sin vencimiento.
 */
@Injectable()
export class PremiumAccessService {
  constructor(
    @InjectRepository(Donation)
    private readonly donationRepository: Repository<Donation>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  // Misma regla que hasPremiumAccess, resuelta para varios alumnos a la vez
  async findPremiumStudentIds(userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();

    const donations = await this.donationRepository.find({
      select: { id: true, userId: true },
      where: { userId: In(userIds), status: DonationStatus.SUCCEEDED },
    });

    return new Set(donations.map((donation) => donation.userId as string));
  }

  async hasPremiumAccess(
    userId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const usersRepository = manager
      ? manager.getRepository(User)
      : this.usersRepository;

    const donationRepository = manager
      ? manager.getRepository(Donation)
      : this.donationRepository;

    const user = await usersRepository.findOneBy({
      id: userId,
    });

    if (!user) return false;

    if (user.role === UserRole.ADMINISTRADOR) {
      return true;
    }

    // Dentro de una transacción, protegemos la donación
    // que habilita el acceso hasta finalizar la operación.
    if (manager) {
      const donation = await donationRepository
        .createQueryBuilder('donation')
        .where('donation.userId = :userId', { userId })
        .andWhere('donation.status = :status', {
          status: DonationStatus.SUCCEEDED,
        })
        .orderBy('donation.id', 'ASC')
        .setLock('pessimistic_read')
        .take(1)
        .getOne();

      return Boolean(donation);
    }

    // Las consultas habituales mantienen su comportamiento.
    const succeeded = await donationRepository.count({
      where: {
        userId,
        status: DonationStatus.SUCCEEDED,
      },
    });

    return succeeded > 0;
  }
}
