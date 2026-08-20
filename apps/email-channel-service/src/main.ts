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
    .setTitle('CEP - Email Channel Service')
    .setDescription('Customer Engagement Platform Email Channel Service')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('engage/email-channel/v1/docs', app, document);

  const port = process.env.PORT || 3006;
  await app.listen(port);
  
  Logger.log(`🚀 Email Channel service is running on: http://localhost:${port}/engage/email-channel/v1/docs`);
}

bootstrap();
