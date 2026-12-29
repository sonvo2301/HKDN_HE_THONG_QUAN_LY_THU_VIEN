# Stage 1: Build ứng dụng Vite React
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN (npm ci --include=dev --no-audit --no-fund || (rm -rf node_modules && npm install --include=dev --no-audit --no-fund)) \
    && test -x node_modules/.bin/vite

COPY . .

ARG VITE_API_BASE_URL=/api
ARG VITE_GEMINI_API_KEY=
ARG VITE_GOOGLE_MAPS_API_KEY=
ARG VITE_MAP_API_KEY=
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_GEMINI_API_KEY=$VITE_GEMINI_API_KEY
ENV VITE_GOOGLE_MAPS_API_KEY=$VITE_GOOGLE_MAPS_API_KEY
ENV VITE_MAP_API_KEY=$VITE_MAP_API_KEY

RUN npm run build

# Stage 2: Phục vụ file tĩnh qua Nginx
FROM nginx:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
