import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { CreateDonationDto } from './dto/create-donation.dto';
import { Donation } from './entities/donation.entity';

export interface DonationsSummaryResponse {
  totalAmount: number;
  totalDonations: number;
}

@Injectable()
export class DonationsRepository {
  constructor(
    @InjectRepository(Donation)
    private readonly donationRepository: Repository<Donation>,
  ) {}

  async create(createDonationDto: CreateDonationDto): Promise<Donation> {
    if (createDonationDto.paymentId) {
      const existing = await this.donationRepository.findOne({
        where: { paymentId: createDonationDto.paymentId },
      });
      if (existing) {
        throw new ConflictException(
          `Ya existe una donación registrada para el paymentId ${createDonationDto.paymentId}.`,
        );
      }
    }

    const donation = this.donationRepository.create({
      donorName: createDonationDto.donorName,
      donorEmail: createDonationDto.donorEmail ?? null,
      amount: createDonationDto.amount,
      currency: (createDonationDto.currency || 'usd').toLowerCase(),
      userId: createDonationDto.userId ?? null,
      paymentId: createDonationDto.paymentId ?? null,
      message: createDonationDto.message ?? null,
      isAnonymous: createDonationDto.isAnonymous ?? false,
      donatedAt: createDonationDto.donatedAt
        ? new Date(createDonationDto.donatedAt)
        : new Date(),
    });

    return this.donationRepository.save(donation);
  }

  async findAll(userId?: string): Promise<Donation[]> {
    const where: FindOptionsWhere<Donation> = {};
    if (userId) {
      where.userId = userId;
    }

    const donations = await this.donationRepository.find({
      where,
      order: { donatedAt: 'DESC' },
    });

    return donations.map((donation) =>
      donation.isAnonymous
        ? { ...donation, donorName: 'Anónimo', donorEmail: null }
        : donation,
    );
  }

  async getSummary(): Promise<DonationsSummaryResponse> {
    const result: { totalAmount: string; totalDonations: string } | undefined =
      await this.donationRepository
        .createQueryBuilder('donation')
        .select('COALESCE(SUM(donation.amount), 0)', 'totalAmount')
        .addSelect('COUNT(donation.id)', 'totalDonations')
        .getRawOne();

    return {
      totalAmount: Number(result?.totalAmount ?? 0),
      totalDonations: Number(result?.totalDonations ?? 0),
    };
  }

  async findOne(id: string): Promise<Donation> {
    const donation = await this.donationRepository.findOne({ where: { id } });
    if (!donation) {
      throw new NotFoundException(`Donación con id ${id} no encontrada.`);
    }
    return donation;
  }
}
