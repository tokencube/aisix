FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --include=dev

COPY . .

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://localhost:8787/health').then(r=>r.ok?process.exit(0):process.exit(1))"

CMD ["node", "--import", "tsx", "src/index.ts"]
