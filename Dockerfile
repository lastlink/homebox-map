# The map as one container to put in front of HomeBox: nginx serves the built map at /map/ and passes everything else,
# HomeBox's own pages, its API and its live-update WebSocket, to HomeBox. The map then shares HomeBox's origin, which
# it must (HomeBox sends no CORS headers), and people use one address for both. HOMEBOX_URL is where nginx finds
# HomeBox; deploy/docker-compose.yml shows the two side by side.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build-only

FROM nginx:1.29-alpine
ENV HOMEBOX_URL=http://homebox:7745
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html/map
EXPOSE 8080
