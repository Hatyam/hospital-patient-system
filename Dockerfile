FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate
COPY src ./src
COPY public ./public
COPY scripts ./scripts
EXPOSE 3000
CMD ["sh", "scripts/start.sh"]
