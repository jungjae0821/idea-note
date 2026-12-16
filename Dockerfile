FROM node:22-bookworm AS frontend
ARG FRONTEND_BASE=/
ARG FRONTEND_REVISION=7f0e57063ebf6b0e8036d9d2ec0454327497a300
WORKDIR /frontend
RUN git init --quiet \
    && git fetch --quiet --depth=1 https://github.com/jungjae0821/idea-note-frontend.git "$FRONTEND_REVISION" \
    && git checkout --quiet --detach FETCH_HEAD
RUN npm ci --no-audit --no-fund
# Firebase 웹 API 키는 저장소·빌드 인자·이미지 레이어에 남기지 않고 BuildKit secret으로만 받는다.
RUN --mount=type=secret,id=firebase_api_key \
    VITE_FIREBASE_API_KEY="$(cat /run/secrets/firebase_api_key 2>/dev/null || true)" \
    VITE_BASE_PATH="$FRONTEND_BASE" npm run build

FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json .npmrc ./
RUN npm ci --include=dev --no-audit --no-fund

COPY . .
RUN npm run build
COPY --from=frontend /frontend/dist/ ./dist/client/
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# 수업 배포 서버(Spring 기준)는 컨테이너의 8080 포트를 본다. SERVER_PORT/PORT가 주어지면 그 값을 쓴다.
EXPOSE 8080

# Pass the container hostname into the Worker; in Kubernetes this is the Pod name.
CMD ["sh", "-c", "exec node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js dev --config dist/server/wrangler.json --local --persist-to .wrangler/state --ip 0.0.0.0 --port \"${SERVER_PORT:-${PORT:-8080}}\" --var \"DEPLOY_POD:${HOSTNAME:-local}\" --var \"PUBLIC_APP_ORIGIN:${PUBLIC_APP_ORIGIN:-https://daelim.minq.live}\" --inspector-port 0"]
