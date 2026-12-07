FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=development LOG_PRETTY=false LOG_LEVEL=info SERVE_CLIENT=true
COPY package.json package-lock.json .npmrc ./
COPY client/package.json ./client/
COPY shared ./shared
COPY server/package.json ./server/
RUN npm ci --omit=dev --workspace=server --workspace=shared --include-workspace-root=false --no-audit --no-fund
COPY server ./server
COPY client/dist ./client/dist
COPY client/dist-visitor ./client/dist-visitor
# Same face models as the visitor site (sent once to keep the upload small).
RUN cp -R client/dist-visitor/face-models client/dist/face-models
COPY uploads-seed ./uploads-seed
COPY start.sh import-db.mjs reset-admin.mjs ./
COPY seed-db ./seed-db
WORKDIR /app/server
CMD ["sh", "/app/start.sh"]
