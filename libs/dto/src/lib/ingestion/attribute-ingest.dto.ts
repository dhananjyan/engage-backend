import { IsString, IsNotEmpty, IsObject } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AttributeIngestDto {
  @ApiProperty({ description: 'Target profile user identifier', example: 'user-12345', required: true })
  @IsString()
  @IsNotEmpty()
  userId!: string;

  @ApiProperty({ description: 'Key-value custom attributes payload metadata snapshot', example: { name: 'John Doe', plan: 'premium' }, required: true })
  @IsObject()
  @IsNotEmpty()
  attributes!: Record<string, any>;
}
