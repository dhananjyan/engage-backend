import { IsString, IsEmail, IsOptional, IsObject } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ProfileEventPropertiesDto {
  @ApiProperty({ description: 'Profile email', example: 'jane@example.com', required: false })
  @IsEmail()
  @IsOptional()
  email?: string;

  @ApiProperty({ description: 'Profile name', example: 'Jane Doe', required: false })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiProperty({ description: 'Profile phone', example: '+1-555-0100', required: false })
  @IsString()
  @IsOptional()
  phone?: string;

  @ApiProperty({ description: 'Profile plan', example: 'premium', required: false })
  @IsString()
  @IsOptional()
  plan?: string;

  @ApiProperty({ description: 'Custom profile attributes', example: { plan: 'premium', country: 'US' }, required: false })
  @IsObject()
  @IsOptional()
  attributes?: Record<string, any>;
}
