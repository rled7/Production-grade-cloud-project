# Dashboard server: serves the static SPA and reverse-proxies /api/<lang>/* to
# the four language backends (same origin -> no CORS; API key injected server-side).
FROM node:20-slim

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

COPY server.js ./
COPY public ./public

RUN groupadd --system app && useradd --system --gid app --create-home app \
    && chown -R app:app /app
USER app

ENV GUI_PORT=8080 \
    API_KEY=local-dev-key \
    TARGET_JS=http://js:8080 \
    TARGET_PYTHON=http://python:8080 \
    TARGET_C=http://c:8080 \
    TARGET_CPP=http://cpp:8080

EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=8s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.GUI_PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
