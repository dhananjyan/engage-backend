import { IsString, IsNotEmpty, IsOptional, IsObject } from 'class-validator';

export class SegmentCreateDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsObject()
  @IsNotEmpty()
  filterDefinition!: Record<string, any>;
}
