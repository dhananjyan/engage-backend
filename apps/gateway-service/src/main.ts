import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app/app.module';
import { CommonLogger, GlobalExceptionFilter, RequestContextStore } from '@engage-backend/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  app.enableCors();
  
  // Use global validation pipes for body checking
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  // Set standard Exception Filter using CommonLogger & ContextStore
  const commonLogger = app.get(CommonLogger);
  const contextStore = app.get(RequestContextStore);
  app.useLogger(commonLogger);
  app.useGlobalFilters(new GlobalExceptionFilter(commonLogger, contextStore));

  // Swagger Documentation Setup
  const config = new DocumentBuilder()
    .setTitle('CEP - API Gateway')
    .setDescription('Customer Engagement Platform Phase 1 API Gateway')
    .setVersion('1.0')
    .addBearerAuth()
    .addApiKey({ type: 'apiKey', name: 'x-api-key', in: 'header' }, 'x-api-key')
    .addApiKey({ type: 'apiKey', name: 'x-request-id', in: 'header' }, 'x-request-id')
    .addApiKey({ type: 'apiKey', name: 'x-timestamp', in: 'header' }, 'x-timestamp')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('engage/gateway/v1/docs', app, document);

  const port = process.env.PORT || 3000;
  await app.listen(port);
  
  Logger.log(`🚀 Gateway service is running on: http://localhost:${port}/engage/gateway/v1/docs`);
}

bootstrap();
