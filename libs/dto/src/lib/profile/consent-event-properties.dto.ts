import { IsString, IsNotEmpty, IsEnum, IsOptional } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ConsentChannel, ConsentStatus } from './consent-update.dto';

export class ConsentEventPropertiesDto {
  @ApiProperty({ description: 'Consent communication channel', enum: ConsentChannel, example: ConsentChannel.EMAIL, required: true })
  @IsEnum(ConsentChannel)
  @IsNotEmpty()
  channel!: ConsentChannel;

  @ApiProperty({ description: 'Consent status', enum: ConsentStatus, example: ConsentStatus.OPTED_OUT, required: true })
  @IsEnum(ConsentStatus)
  @IsNotEmpty()
  status!: ConsentStatus;

  @ApiProperty({ description: 'Reason for consent update', example: 'User clicked unsubscribe in email footer', required: false })
  @IsString()
  @IsOptional()
  updatedReason?: string;
}
