import { IsUUID, IsNotEmpty, IsObject } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AttributeIngestDto {
  @ApiProperty({ description: 'Target profile user UUID', example: '549b4787-2dc4-4be7-862b-c7320bc55151', required: true })
  @IsUUID()
  @IsNotEmpty()
  userId!: string;

  @ApiProperty({ description: 'Key-value custom attributes payload metadata snapshot', example: { name: 'John Doe', plan: 'premium' }, required: true })
  @IsObject()
  @IsNotEmpty()
  attributes!: Record<string, any>;
}
