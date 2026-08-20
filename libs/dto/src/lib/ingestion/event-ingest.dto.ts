import { IsString, IsNotEmpty, IsUUID, IsOptional, IsObject, IsISO8601, IsEnum } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export enum EventSource {
  SDK_WEB = 'sdk_web',
  SDK_MOBILE = 'sdk_mobile',
  API = 'api',
  CSV_IMPORT = 'csv_import',
}

export class EventIngestDto {
  @ApiProperty({ description: 'The name of the event tracked', example: 'product_clicked', required: true })
  @IsString()
  @IsNotEmpty()
  eventName!: string;

  @ApiProperty({ description: 'Target profile user UUID', example: '549b4787-2dc4-4be7-862b-c7320bc55151', required: true })
  @IsUUID()
  @IsNotEmpty()
  userId!: string;

  @ApiProperty({ description: 'Key-value custom payload metadata properties', example: { category: 'electronics', price: 299.99 }, required: false })
  @IsObject()
  @IsOptional()
  properties?: Record<string, any>;

  @ApiProperty({ description: 'Origin source platform channel identifier', enum: EventSource, example: EventSource.API, required: true })
  @IsEnum(EventSource)
  @IsNotEmpty()
  source!: EventSource;

  @ApiProperty({ description: 'ISO8601 date timestamp representing when event occurred', example: '2026-08-18T14:29:34Z', required: true })
  @IsISO8601()
  @IsNotEmpty()
  occurredAt!: string;
}
