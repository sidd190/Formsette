FROM node:24-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/web/dist web/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /formsette . && mkdir /data

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /formsette /usr/local/bin/formsette
COPY --from=build --chown=nonroot:nonroot /data /data
ENV FORMSETTE_DB=/data/formsette.db FORMSETTE_ADDR=0.0.0.0:3300
VOLUME /data
EXPOSE 3300
ENTRYPOINT ["formsette"]
