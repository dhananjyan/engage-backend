FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate --schema=apps/template-service/prisma/schema.prisma
RUN npx nx build template-service
CMD ["node", "dist/apps/template-service/main.js"]
