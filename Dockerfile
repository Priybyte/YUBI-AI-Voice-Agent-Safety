FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY src/server/package.json ./src/server/package.json
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY package.json package-lock.json ./
COPY src/server/package.json ./src/server/package.json
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/src/server ./src/server
EXPOSE 4000
CMD ["node", "dist/server/index.js"]
