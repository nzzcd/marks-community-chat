# Alternativa ao render.yaml: deploy com Docker (ex.: Render, Fly.io, VPS).
FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY . .

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]
