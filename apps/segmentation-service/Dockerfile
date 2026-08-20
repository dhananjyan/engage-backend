FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=apps/segmentation-service/prisma/schema.prisma
RUN npx nx build segmentation-service
CMD ["node", "dist/apps/segmentation-service/main.js"]
