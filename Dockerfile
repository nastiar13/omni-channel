FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
COPY tsconfig.json ./

RUN npm install

COPY . .

RUN npm run build # You would need to add a build script, or just use ts-node for dev

CMD ["npx", "ts-node", "-r", "tsconfig-paths/register", "apps/gateway/src/main.ts"]
