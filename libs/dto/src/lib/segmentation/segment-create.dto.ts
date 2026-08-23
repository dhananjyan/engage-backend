import { IsString, IsNotEmpty, IsOptional, IsObject } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SegmentCreateDto {
  @ApiProperty({ description: 'The unique name of the segment definition', example: 'Premium US Users' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ description: 'Optional detailed description of the segment audience criteria', example: 'Users who are on premium plan and live in US', required: false })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({
    description: 'The recursive logical rule tree definition. Supports "condition" nodes (AND/OR) and leaf nodes (attribute/event comparisons). Nesting depth is capped at 5, and total leaf count is capped at 50.',
    example: {
      condition: 'AND',
      rules: [
        { type: 'attribute', field: 'plan', operator: 'equals', value: 'premium' },
        { type: 'event', eventName: 'purchase_completed', withinDays: 30 }
      ]
    }
  })
  @IsObject()
  @IsNotEmpty()
  filterDefinition!: Record<string, any>;
}
