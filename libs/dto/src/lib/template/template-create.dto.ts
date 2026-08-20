import { IsString, IsNotEmpty, IsEnum, IsOptional, IsObject } from 'class-validator';

export enum TemplateChannel {
  EMAIL = 'email',
  PUSH = 'push',
}

export class TemplateCreateDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsEnum(TemplateChannel)
  @IsNotEmpty()
  channel!: TemplateChannel;

  @IsString()
  @IsOptional()
  subject?: string;

  @IsObject()
  @IsNotEmpty()
  body!: Record<string, any>;
}
