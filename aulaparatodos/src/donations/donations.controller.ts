import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles/roles.guard';
import { UserRole } from '../users/user.entity';
import { DonationsService } from './donations.service';
import { CreateDonationDto } from './dto/create-donation.dto';
import { DonationStatus } from './entities/donation.entity';

@Controller('donations')
export class DonationsController {
  constructor(private readonly donationsService: DonationsService) {}

  @Post('checkout')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO, UserRole.ADMINISTRADOR)
  createCheckout(
    @Req() req: AuthenticatedRequest,
    @Body() createDonationDto: CreateDonationDto,
  ) {
    return this.donationsService.createCheckoutSession({
      ...createDonationDto,
      userId: req.user.sub,
    });
  }

  @SkipThrottle()
  @Post('webhook')
  handleWebhook(
    @Headers('stripe-signature') signature: string,
    @Req() req: RawBodyRequest<Request>,
  ) {
    return this.donationsService.handleWebhook(signature, req.rawBody);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO, UserRole.ADMINISTRADOR)
  findMyDonations(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: DonationStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.donationsService.findAll(
      status,
      req.user.sub,
      page ? Number(page) : 1,
      limit ? Number(limit) : 10,
    );
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  findAll(
    @Query('status') status?: DonationStatus,
    @Query('userId') userId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.donationsService.findAll(
      status,
      userId,
      page ? Number(page) : 1,
      limit ? Number(limit) : 10,
    );
  }

  @Get('summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  getSummary() {
    return this.donationsService.getSummary();
  }

  @Get('session/:sessionId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO, UserRole.ADMINISTRADOR)
  findBySessionId(
    @Param('sessionId') sessionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.donationsService.findBySessionId(sessionId, req.user.sub);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  findOne(@Param('id') id: string) {
    return this.donationsService.findOne(id);
  }
}
