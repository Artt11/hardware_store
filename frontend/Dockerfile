# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
# Product photos live in the `product-images` volume written by the seeder (mounted read-only).
USER root
RUN mkdir -p /usr/share/nginx/html/images/products \
 && chown -R 101:101 /usr/share/nginx/html/images
USER 101
EXPOSE 8080
