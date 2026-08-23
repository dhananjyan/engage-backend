import { IsOptional, IsInt, Min, IsObject, IsNotEmpty } from 'class-validator';
import { Type } from 'class-transformer';

export class ListMembersQueryDto {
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

export class EvaluateSegmentDto {
  @IsObject()
  @IsNotEmpty()
  filterDefinition!: Record<string, any>;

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
