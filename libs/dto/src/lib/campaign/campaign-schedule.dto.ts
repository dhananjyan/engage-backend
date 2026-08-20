import { IsISO8601, IsNotEmpty } from 'class-validator';

export class CampaignScheduleDto {
  @IsISO8601()
  @IsNotEmpty()
  runAt!: string;
}
