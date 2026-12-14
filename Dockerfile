FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY backend/src/intelligence ./backend/src/intelligence
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/backend/dist ./backend/dist
COPY backend/src/server.mjs backend/src/auth.mjs ./backend/src/
COPY backend/src/data ./backend/src/data
COPY backend/src/ai ./backend/src/ai
COPY frontend ./frontend
EXPOSE 8080
CMD ["npm", "run", "serve"]
