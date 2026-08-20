FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=apps/campaign-service/prisma/schema.prisma
RUN npx nx build campaign-service
CMD ["node", "dist/apps/campaign-service/main.js"]
