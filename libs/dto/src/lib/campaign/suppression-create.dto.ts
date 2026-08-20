import { IsUUID, IsNotEmpty, IsString, IsEnum } from 'class-validator';

export enum SuppressionChannel {
  EMAIL = 'email',
  PUSH = 'push',
  SMS = 'sms',
  WHATSAPP = 'whatsapp',
  GLOBAL = 'global',
}

export class SuppressionCreateDto {
  @IsUUID()
  @IsNotEmpty()
  userId!: string;

  @IsEnum(SuppressionChannel)
  @IsNotEmpty()
  channel!: SuppressionChannel;

  @IsString()
  @IsNotEmpty()
  reason!: string;
}
