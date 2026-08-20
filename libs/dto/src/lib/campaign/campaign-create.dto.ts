import { IsString, IsNotEmpty, IsEnum, IsUUID } from 'class-validator';

export enum CampaignChannel {
  EMAIL = 'email',
  PUSH = 'push',
}

export class CampaignCreateDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(CampaignChannel)
  @IsNotEmpty()
  channel!: CampaignChannel;

  @IsUUID()
  @IsNotEmpty()
  segmentId!: string;

  @IsUUID()
  @IsNotEmpty()
  templateId!: string;
}
