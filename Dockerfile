FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY bin/neuroboy-mcp.mjs ./bin/neuroboy-mcp.mjs
USER node
ENTRYPOINT ["node", "/app/bin/neuroboy-mcp.mjs"]
