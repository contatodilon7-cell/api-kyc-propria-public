FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY lib ./lib
COPY server.js ./
RUN mkdir -p /app/data
ENV PORT=3855
ENV HOST=0.0.0.0
EXPOSE 3855
CMD ["node", "--no-warnings", "server.js"]
