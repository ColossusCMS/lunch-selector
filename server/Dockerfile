FROM node:22-bookworm-slim

RUN install -d -o node -g node /app/server

USER node
WORKDIR /app

COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

COPY package.json ./
COPY js/ ./js/
COPY server/*.js ./server/

EXPOSE 8787
CMD ["node", "server/index.js"]
