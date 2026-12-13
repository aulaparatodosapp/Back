import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { User, UserRole } from '../users/user.entity';
import { Donation, DonationStatus } from './entities/donation.entity';

/**
 * Única fuente de verdad sobre el acceso premium: basta una donación exitosa,
 * de cualquier importe, y vale para todas las clases premium sin vencimiento.
 * Se calcula en cada consulta, así que un reembolso total lo quita al instante.
 */
@Injectable()
export class PremiumAccessService {
  constructor(
    @InjectRepository(Donation)
    private readonly donationRepository: Repository<Donation>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async hasPremiumAccess(userId: string): Promise<boolean> {
    const user = await this.usersRepository.findOneBy({ id: userId });

    if (!user) return false;
    if (user.role === UserRole.ADMINISTRADOR) return true;

    const succeeded = await this.donationRepository.count({
      where: { userId, status: DonationStatus.SUCCEEDED },
    });

    return succeeded > 0;
  }
}
