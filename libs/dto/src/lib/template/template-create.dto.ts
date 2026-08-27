import { IsString, IsNotEmpty, IsOptional, IsObject } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class TemplateCreateDto {
  @ApiProperty({ description: 'The template name', example: 'Welcome Message', required: true })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ description: 'The messaging channel', example: 'email', required: true })
  @IsString()
  @IsNotEmpty()
  channel!: string;

  @ApiProperty({ description: 'The email subject line (required for email, must be null for push)', example: 'Welcome {{user.name}}!', required: false })
  @IsString()
  @IsOptional()
  subject?: string;

  @ApiProperty({
    description: 'The channel-specific body payload structure',
    example: { html: '<p>Welcome {{user.name}}</p>', variables: ['user.name'] },
    required: true
  })
  @IsObject()
  @IsNotEmpty()
  body!: Record<string, any>;
}
