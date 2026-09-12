import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app/app.module';
import { CommonLogger, GlobalExceptionFilter, RequestContextStore } from '@engage-backend/common';
import { ConfigService } from '@nestjs/config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  const configService = app.get(ConfigService);
  const commonLogger = app.get(CommonLogger);
  const contextStore = app.get(RequestContextStore);
  app.useLogger(commonLogger);
  app.useGlobalFilters(new GlobalExceptionFilter(commonLogger, contextStore));

  const systemEventNames = configService.get<string>('SYSTEM_EVENT_NAMES');
  commonLogger.customLog(
    'info',
    'ingestion-service',
    'bootstrap',
    `Loaded SYSTEM_EVENT_NAMES: ${systemEventNames}`
  );
  
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('CEP - Ingestion Service')
    .setDescription('Customer Engagement Platform Ingestion Service')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('engage/ingestion/v1/docs', app, document);

  const port = process.env.PORT || 3001;
  await app.listen(port);
  
  Logger.log(`🚀 Ingestion service is running on: http://localhost:${port}/engage/ingestion/v1/docs`);
}

bootstrap();
