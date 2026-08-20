FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=apps/push-channel-service/prisma/schema.prisma
RUN npx nx build push-channel-service
CMD ["node", "dist/apps/push-channel-service/main.js"]
