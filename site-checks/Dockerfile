# The image tag must match the playwright version in package.json.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /checks
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY check.mjs ./
USER pwuser
ENTRYPOINT ["node", "check.mjs"]
