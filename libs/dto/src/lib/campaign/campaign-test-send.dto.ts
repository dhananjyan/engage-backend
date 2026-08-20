import { IsUUID, IsNotEmpty } from 'class-validator';

export class CampaignTestSendDto {
  @IsUUID()
  @IsNotEmpty()
  userId!: string;
}
