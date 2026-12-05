FROM oven/bun:1.1-alpine
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile || bun install
COPY . .
ENV PORT=10000
EXPOSE 10000
CMD ["bun", "index.ts"]
