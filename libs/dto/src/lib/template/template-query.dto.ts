import { IsOptional, IsInt, Min, IsString, IsNotEmpty, IsUUID, IsObject } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

export class ListTemplatesQueryDto {
  @ApiProperty({ description: 'Page offset', example: 1, required: false })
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

  @ApiProperty({ description: 'Filter templates by channel', example: 'email', required: false })
  @IsOptional()
  @IsString()
  channel?: string;
}

export class TemplateIdParamDto {
  @ApiProperty({ description: 'Template ID', example: '549b4787-2dc4-4be7-862b-c7320bc55151', required: true })
  @IsUUID()
  @IsNotEmpty()
  id!: string;
}

export class RenderVersionDto {
  @ApiProperty({
    description: 'Personalization variables context payload used for template interpolation',
    example: { user: { name: 'Alice', plan: 'gold' } },
    required: true
  })
  @IsObject()
  @IsNotEmpty()
  context!: Record<string, any>;
}
