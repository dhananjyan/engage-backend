FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=apps/ingestion-service/prisma/schema.prisma
RUN npx nx build ingestion-service
CMD ["node", "dist/apps/ingestion-service/main.js"]
