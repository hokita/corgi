FROM node:26.15.0-alpine@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3 AS builder
ENV OPENUI_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:26.15.0-alpine@sha256:df75aada7d777a1df91caffb68473c444bd6c9704280d878e6d66b4f638a58d3
ENV OPENUI_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
RUN apk upgrade --no-cache libcrypto3 libssl3 busybox busybox-binsh ssl_client
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=builder /app/dist ./dist
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
