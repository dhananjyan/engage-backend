import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app/app.module';
import { CommonLogger, GlobalExceptionFilter, RequestContextStore } from '@engage-backend/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const commonLogger = app.get(CommonLogger);
  const contextStore = app.get(RequestContextStore);
  app.useLogger(commonLogger);
  app.useGlobalFilters(new GlobalExceptionFilter(commonLogger, contextStore));

  const config = new DocumentBuilder()
    .setTitle('CEP - Segmentation Service')
    .setDescription('Customer Engagement Platform Segmentation Service')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('engage/segmentation/v1/docs', app, document);

  const port = process.env.PORT || 3003;
  await app.listen(port);
  
  Logger.log(`🚀 Segmentation service is running on: http://localhost:${port}/engage/segmentation/v1/docs`);
}

bootstrap();
