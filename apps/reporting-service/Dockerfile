FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=apps/reporting-service/prisma/schema.prisma
RUN npx nx build reporting-service
CMD ["node", "dist/apps/reporting-service/main.js"]
