FROM node:22-alpine AS build
WORKDIR /app/mobile
COPY mobile/package.json mobile/package-lock.json ./
RUN npm ci
COPY shared/ /app/shared/
COPY mobile/ ./
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/mobile/dist /usr/share/nginx/html
COPY mobile/nginx.docker.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
