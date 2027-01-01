# The image tag must match the playwright version in package.json.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /e2e
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY playwright.config.js app.spec.js ./
RUN chown pwuser /e2e
USER pwuser
CMD ["npx", "playwright", "test"]
