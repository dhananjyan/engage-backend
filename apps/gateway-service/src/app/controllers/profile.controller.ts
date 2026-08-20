import { Controller, Get, Patch, Param, Body, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { ProfileProxyService } from '../proxies/profile-proxy.service';
import { GatewayAuthGuard } from '../gateway-auth.guard';
import { UpdateConsentDto, ListUsersQueryDto, UserIdParamDto } from '@engage-backend/dto';

@ApiTags('Profile')
@ApiBearerAuth()
@Controller('engage/profile/v1')
@UseGuards(GatewayAuthGuard)
export class ProfileGatewayController {
  constructor(private readonly proxyService: ProfileProxyService) {}

  @Get('users')
  @ApiOperation({ summary: 'List and paginate profile users', description: 'Lists users scoped by the tenant identifier. Offsets default to page=1, limit=20 (strictly capped at 100).' })
  async listUsers(@Res() res: Response, @Query() query: ListUsersQueryDto) {
    const result = await this.proxyService.forwardListUsers(query);
    return res.status(result.status).json(result.data);
  }

  @Get('users/:userId')
  @ApiOperation({ summary: 'Get profile details with event history', description: 'Assembles a detailed user view merging profile database parameters with historical events fetched synchronously from ingestion-service.' })
  async getUser(@Res() res: Response, @Param() params: UserIdParamDto) {
    const result = await this.proxyService.forwardGetUser(params.userId);
    return res.status(result.status).json(result.data);
  }

  @Patch('users/:userId/consent')
  @ApiOperation({ summary: 'Update messaging channel consent status', description: 'Audits and updates channel-specific consent status. Enforces class validations and requires an audit reason comment.' })
  async updateConsent(
    @Res() res: Response,
    @Param() params: UserIdParamDto,
    @Body() dto: UpdateConsentDto
  ) {
    const result = await this.proxyService.forwardUpdateConsent(params.userId, dto);
    return res.status(result.status).json(result.data);
  }

  @Get('users/:userId/consent')
  @ApiOperation({ summary: 'Get user consent channel details', description: 'Lists consent channel records for the user. Supports optional single channel query filtering.' })
  @ApiQuery({ name: 'channel', description: 'Filter records by specific channel identifier', required: false, enum: ['email', 'push', 'sms', 'whatsapp'] })
  async getConsent(
    @Res() res: Response,
    @Param() params: UserIdParamDto,
    @Query('channel') channel?: string
  ) {
    const result = await this.proxyService.forwardGetConsent(params.userId, channel);
    return res.status(result.status).json(result.data);
  }
}
