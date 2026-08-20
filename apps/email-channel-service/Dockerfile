FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=apps/email-channel-service/prisma/schema.prisma
RUN npx nx build email-channel-service
CMD ["node", "dist/apps/email-channel-service/main.js"]
