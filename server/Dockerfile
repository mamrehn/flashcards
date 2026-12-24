FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY src ./src
EXPOSE 8080
# Node runs the TypeScript directly (type stripping), there is no build step.
CMD ["node", "src/main.ts"]
