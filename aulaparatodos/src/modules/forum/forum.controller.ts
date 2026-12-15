import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles/roles.guard';
import { UserRole } from '../../users/user.entity';
import {
  CreateReplyDto,
  CreateThreadDto,
  ListAdminThreadsDto,
  ListThreadsDto,
  ToggleDto,
} from './dto/forum.dto';
import { ForumService } from './forum.service';

@ApiTags('Forum')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ForumController {
  constructor(private readonly forumService: ForumService) {}

  @Get('courses/:courseId/forum/threads')
  @ApiOperation({ summary: 'Hilos del foro de un curso' })
  list(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query() filters: ListThreadsDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.forumService.listCourseThreads(req.user.sub, courseId, filters);
  }

  @Post('courses/:courseId/forum/threads')
  @ApiOperation({ summary: 'Publicar una pregunta' })
  create(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: CreateThreadDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.forumService.createThread(req.user.sub, courseId, dto);
  }

  @Get('forum/threads/:threadId')
  @ApiOperation({ summary: 'Hilo con sus respuestas' })
  findOne(
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.forumService.getThread(req.user.sub, threadId);
  }

  @Post('forum/threads/:threadId/replies')
  @ApiOperation({ summary: 'Responder un hilo' })
  reply(
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @Body() dto: CreateReplyDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.forumService.createReply(req.user.sub, threadId, dto);
  }
}

@ApiTags('Forum (admin)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMINISTRADOR)
@Controller('admin/forum')
export class AdminForumController {
  constructor(private readonly forumService: ForumService) {}

  @Get('threads')
  @ApiOperation({ summary: 'Hilos de todos los cursos' })
  list(@Query() filters: ListAdminThreadsDto) {
    return this.forumService.listAllThreads(filters);
  }

  @Patch('threads/:threadId/pin')
  pin(
    @Param('threadId', ParseUUIDPipe) id: string,
    @Body() { value }: ToggleDto,
  ) {
    return this.forumService.updateThread(id, { pinned: value });
  }

  @Patch('threads/:threadId/close')
  close(
    @Param('threadId', ParseUUIDPipe) id: string,
    @Body() { value }: ToggleDto,
  ) {
    return this.forumService.updateThread(id, { closed: value });
  }

  @Patch('threads/:threadId/hide')
  hide(
    @Param('threadId', ParseUUIDPipe) id: string,
    @Body() { value }: ToggleDto,
  ) {
    return this.forumService.updateThread(id, { hidden: value });
  }

  @Delete('threads/:threadId')
  remove(@Param('threadId', ParseUUIDPipe) id: string) {
    return this.forumService.deleteThread(id);
  }

  @Patch('replies/:replyId/official')
  official(
    @Param('replyId', ParseUUIDPipe) id: string,
    @Body() { value }: ToggleDto,
  ) {
    return this.forumService.setOfficial(id, value);
  }

  @Patch('replies/:replyId/hide')
  hideReply(
    @Param('replyId', ParseUUIDPipe) id: string,
    @Body() { value }: ToggleDto,
  ) {
    return this.forumService.setReplyHidden(id, value);
  }

  @Delete('replies/:replyId')
  removeReply(@Param('replyId', ParseUUIDPipe) id: string) {
    return this.forumService.deleteReply(id);
  }
}
