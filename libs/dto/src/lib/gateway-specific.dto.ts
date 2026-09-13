import { IsUUID, IsNotEmpty, IsOptional, IsInt, Min, IsString, IsEnum, IsObject, IsEmail, MinLength, Matches, IsISO8601 } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { EventIngestDto, EventSource } from './ingestion/event-ingest.dto';
import { AttributeIngestDto } from './ingestion/attribute-ingest.dto';
import { ConsentUpdateDto, ConsentChannel, ConsentStatus } from './profile/consent-update.dto';
import { SegmentCreateDto } from './segmentation/segment-create.dto';
import { TemplateCreateDto } from './template/template-create.dto';
import { CampaignCreateDto } from './campaign/campaign-create.dto';
import { CampaignTestSendDto } from './campaign/campaign-test-send.dto';
import { CampaignScheduleDto } from './campaign/campaign-schedule.dto';
import { SuppressionCreateDto } from './campaign/suppression-create.dto';

// Ingestion DTOs
export class IngestEventDto {
  @ApiProperty({ description: 'The name of the event tracked', example: 'purchase_completed', required: true })
  @IsString()
  @IsNotEmpty()
  eventName!: string;

  @ApiProperty({ description: 'Target profile user identifier', example: 'user-12345', required: true })
  @IsString()
  @IsNotEmpty()
  userId!: string;

  @ApiProperty({ description: 'Key-value custom payload metadata properties', example: { item: 'Socks', price: 9.99 }, required: false })
  @IsObject()
  @IsOptional()
  properties?: Record<string, any>;

  @ApiProperty({ description: 'Origin source platform channel identifier', enum: EventSource, example: EventSource.API, required: true })
  @IsEnum(EventSource)
  @IsNotEmpty()
  source!: EventSource;

  @ApiProperty({ description: 'ISO8601 date timestamp representing when event occurred', example: '2026-09-12T14:00:00Z', required: true })
  @IsISO8601()
  @IsNotEmpty()
  occurredAt!: string;
}

export class IngestAttributesDto {
  @ApiProperty({ description: 'Target profile user identifier', example: 'user-12345', required: true })
  @IsString()
  @IsNotEmpty()
  userId!: string;

  @ApiProperty({ description: 'Key-value custom attributes payload metadata snapshot', example: { name: 'Jane Doe', plan: 'premium', age: 30 }, required: true })
  @IsObject()
  @IsNotEmpty()
  attributes!: Record<string, any>;
}

export class ImportIdParamDto {
  @IsUUID()
  @IsNotEmpty()
  importId!: string;
}

// Profile
export class ListUsersQueryDto {
  @ApiProperty({ description: 'Pagination page number', example: 1, required: false })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiProperty({ description: 'Number of records per page (max 100)', example: 20, required: false })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;

  @ApiProperty({ description: 'Filter profiles by exact email match', example: 'user@example.com', required: false })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiProperty({ description: 'Filter profiles by exact externalUserId match', example: 'ext-user-123', required: false })
  @IsOptional()
  @IsString()
  externalUserId?: string;

  @ApiProperty({ description: 'Filter profiles by search string across email, name, externalUserId, phone', example: 'john', required: false })
  @IsOptional()
  @IsString()
  search?: string;
}

export class UserIdParamDto {
  @ApiProperty({ description: 'The unique profile user external identifier', example: 'ext-user-123', required: true })
  @IsString()
  @IsNotEmpty()
  userId!: string;
}

export class UpdateConsentDto {
  @ApiProperty({ description: 'Target messaging channel', enum: ConsentChannel, example: ConsentChannel.EMAIL, required: true })
  @IsEnum(ConsentChannel)
  @IsNotEmpty()
  channel!: ConsentChannel;

  @ApiProperty({ description: 'New messaging consent status value', enum: ConsentStatus, example: ConsentStatus.OPTED_IN, required: true })
  @IsEnum(ConsentStatus)
  @IsNotEmpty()
  status!: ConsentStatus;

  @ApiProperty({ description: 'Audit trail change reason comment', example: 'User updated email notifications preference', required: true })
  @IsString()
  @IsNotEmpty()
  updatedReason!: string;
}

// Segmentation
export class CreateSegmentDto extends SegmentCreateDto {}

export class ListSegmentsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;
}

export class SegmentIdParamDto {
  @IsUUID()
  @IsNotEmpty()
  id!: string;
}

// Template
export class CreateTemplateDto extends TemplateCreateDto {}
export class UpdateTemplateDto extends TemplateCreateDto {}

// Campaign
export class CreateCampaignDto extends CampaignCreateDto {}

export class CampaignIdParamDto {
  @IsUUID()
  @IsNotEmpty()
  id!: string;
}

export class TestSendDto extends CampaignTestSendDto {}
export class ScheduleCampaignDto extends CampaignScheduleDto {}
export class CreateSuppressionDto extends SuppressionCreateDto {}

// Auth DTOs
export class RegisterDto {
  @ApiProperty({ description: 'The name of the tenant account', example: 'Acme Corp', required: true })
  @IsString()
  @IsNotEmpty()
  tenantName!: string;

  @ApiProperty({ description: 'Administrative email address', example: 'admin@acmecorp.com', required: true })
  @IsEmail()
  @IsNotEmpty()
  email!: string;

  @ApiProperty({ description: 'Account password (min 8 chars, at least 1 number)', example: 'SecurePassword123!', required: true })
  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  @Matches(/(?=.*[0-9])/, { message: 'Password must contain at least one number' })
  @IsNotEmpty()
  password!: string;
}

export class LoginDto {
  @ApiProperty({ description: 'Admin account email', example: 'admin@acmecorp.com', required: true })
  @IsEmail()
  @IsNotEmpty()
  email!: string;

  @ApiProperty({ description: 'Account password', example: 'SecurePassword123!', required: true })
  @IsString()
  @IsNotEmpty()
  password!: string;
}

export class RefreshDto {
  @ApiProperty({ description: 'Active token rotation JWT refresh string', example: 'eyJhbGciOiJIUzI1NiIsIn...', required: true })
  @IsString()
  @IsNotEmpty()
  refreshToken!: string;
}

export class CreateProfileDto {
  @ApiProperty({ description: 'The unique profile user UUID', example: '549b4787-2dc4-4be7-862b-c7320bc55151', required: true })
  @IsUUID()
  @IsNotEmpty()
  userId!: string;

  @ApiProperty({ description: 'The external user ID mapping', example: 'ext-user-123', required: true })
  @IsString()
  @IsNotEmpty()
  externalUserId!: string;

  @ApiProperty({ description: 'Profile email', example: 'user@example.com', required: false })
  @IsEmail()
  @IsOptional()
  email?: string;

  @ApiProperty({ description: 'Profile name', example: 'John Doe', required: false })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiProperty({ description: 'Profile plan type', example: 'premium', required: false })
  @IsString()
  @IsOptional()
  plan?: string;

  @ApiProperty({ description: 'Custom attributes metadata snapshot', example: { company: 'Acme' }, required: false })
  @IsObject()
  @IsOptional()
  attributes?: Record<string, any>;
}
