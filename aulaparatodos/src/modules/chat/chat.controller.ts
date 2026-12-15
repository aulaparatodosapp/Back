import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { ChatService } from './chat.service';
import { ChatRequestDto } from './dto/chat.dto';

@ApiTags('Chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Consultar al asistente virtual' })
  ask(@Body() dto: ChatRequestDto, @Req() req: AuthenticatedRequest) {
    return this.chatService.ask(req.user.sub, dto);
  }
}
