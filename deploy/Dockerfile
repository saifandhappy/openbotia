FROM node:24-bookworm-slim AS build

ENV PNPM_HOME=/pnpm
ENV PATH="${PNPM_HOME}:${PATH}"
RUN npm install --global pnpm@12.30.1

WORKDIR /workspace
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build
RUN pnpm prune --prod

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /workspace /app

FROM runtime AS migrate
CMD ["node", "packages/db/dist/migrate.js"]

FROM runtime AS bot
EXPOSE 8080
CMD ["node", "apps/bot/dist/index.js"]

FROM runtime AS jobs
EXPOSE 8081
CMD ["node", "apps/jobs/dist/index.js"]
