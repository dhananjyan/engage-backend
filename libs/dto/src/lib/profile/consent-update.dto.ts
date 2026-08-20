import { IsString, IsNotEmpty, IsEnum, IsOptional } from 'class-validator';

export enum ConsentChannel {
  EMAIL = 'email',
  PUSH = 'push',
  SMS = 'sms',
  WHATSAPP = 'whatsapp',
}

export enum ConsentStatus {
  OPTED_IN = 'opted_in',
  OPTED_OUT = 'opted_out',
  BOUNCED = 'bounced',
}

export class ConsentUpdateDto {
  @IsEnum(ConsentChannel)
  @IsNotEmpty()
  channel!: ConsentChannel;

  @IsEnum(ConsentStatus)
  @IsNotEmpty()
  status!: ConsentStatus;

  @IsString()
  @IsOptional()
  updatedReason?: string;
}
