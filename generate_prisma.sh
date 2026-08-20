#!/bin/bash
echo "Generating Prisma Client for ingestion-service..."
npx prisma generate --schema=apps/ingestion-service/prisma/schema.prisma

echo "Generating Prisma Client for profile-service..."
npx prisma generate --schema=apps/profile-service/prisma/schema.prisma

echo "Generating Prisma Client for segmentation-service..."
npx prisma generate --schema=apps/segmentation-service/prisma/schema.prisma

echo "Generating Prisma Client for template-service..."
npx prisma generate --schema=apps/template-service/prisma/schema.prisma

echo "Generating Prisma Client for campaign-service..."
npx prisma generate --schema=apps/campaign-service/prisma/schema.prisma

echo "Generating Prisma Client for email-channel-service..."
npx prisma generate --schema=apps/email-channel-service/prisma/schema.prisma

echo "Generating Prisma Client for push-channel-service..."
npx prisma generate --schema=apps/push-channel-service/prisma/schema.prisma

echo "Generating Prisma Client for reporting-service..."
npx prisma generate --schema=apps/reporting-service/prisma/schema.prisma

echo "All Prisma Clients generated successfully."
