FROM node:26.14.0-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Short commit SHA the app reports as its release in client log entries. .git is not in
# the build context, so the release workflow passes it in; other builds report "dev".
ARG VITE_RELEASE=dev
ENV VITE_RELEASE=$VITE_RELEASE
RUN npm run build

FROM nginx:1.28-alpine
# Pull current Alpine security fixes; the tagged base image can lag behind them.
RUN apk upgrade --no-cache
COPY deploy/frontend.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
EXPOSE 80
