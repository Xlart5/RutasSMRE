FROM node:20-alpine
WORKDIR /app

# Next.js incrusta las variables NEXT_PUBLIC_* en el bundle durante `next build`,
# por eso deben llegar como ARG de construccion y no solo como variable de entorno.
ARG NEXT_PUBLIC_API_URL=http://localhost:3000
ARG NEXT_PUBLIC_GRAFANA_URL=http://localhost:3002
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_GRAFANA_URL=$NEXT_PUBLIC_GRAFANA_URL

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

ENV PORT=3001
ENV HOSTNAME=0.0.0.0
EXPOSE 3001

CMD ["npm", "start"]
