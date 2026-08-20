import { Controller, Get, Param, UseGuards, Req } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { TenantGuard, InternalAuthGuard } from '@engage-backend/common';

@Controller('engage/email-channel/v1')
@UseGuards(TenantGuard, InternalAuthGuard)
export class EmailChannelController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('deliveries/:campaignId')
  async getDeliveries(@Req() req: any, @Param('campaignId') campaignId: string) {
    return this.prisma.deliveryLog.findMany({
      where: {
        tenantId: req.tenantId,
        campaignId,
      },
    });
  }
}
