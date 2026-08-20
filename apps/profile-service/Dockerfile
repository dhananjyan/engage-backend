FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=apps/profile-service/prisma/schema.prisma
RUN npx nx build profile-service
CMD ["node", "dist/apps/profile-service/main.js"]
