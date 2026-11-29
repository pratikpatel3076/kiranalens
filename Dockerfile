FROM node:20-slim

WORKDIR /app

COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

COPY server/ ./server/
COPY client/ ./client/

WORKDIR /app/server

EXPOSE 4000

CMD ["node", "index.js"]
