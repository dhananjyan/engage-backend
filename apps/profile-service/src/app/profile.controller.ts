import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ProfileService } from './profile.service';
import { ListUsersQueryDto, UserIdParamDto, UpdateConsentDto, CreateProfileDto } from '@engage-backend/dto';
import { TenantGuard, InternalAuthGuard } from '@engage-backend/common';

@Controller('engage/profile/v1')
@UseGuards(TenantGuard)
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get('users')
  async listUsers(@Req() req: any, @Query() query: ListUsersQueryDto) {
    return this.profileService.listProfiles(req.tenantId, query);
  }

  @Get('users/:userId')
  async getUser(@Req() req: any, @Param() params: UserIdParamDto) {
    return this.profileService.getProfile(req.tenantId, params.userId);
  }

  @Patch('users/:userId/consent')
  async updateConsent(
    @Req() req: any,
    @Param() params: UserIdParamDto,
    @Body() dto: UpdateConsentDto,
  ) {
    return this.profileService.updateConsent(req.tenantId, params.userId, dto);
  }

  @Get('users/:userId/consent')
  @UseGuards(InternalAuthGuard)
  async getConsentInternal(
    @Req() req: any,
    @Param() params: UserIdParamDto,
    @Query('channel') channel?: string,
  ) {
    return this.profileService.getConsent(req.tenantId, params.userId, channel);
  }

  @Post('users')
  @UseGuards(InternalAuthGuard)
  async createProfile(@Req() req: any, @Body() dto: CreateProfileDto) {
    return this.profileService.createProfile(req.tenantId, dto);
  }
}
