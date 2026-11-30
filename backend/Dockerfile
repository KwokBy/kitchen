FROM golang:1.23-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /out/xiguifei-kitchen-api .

FROM alpine:3.20
COPY --from=builder /out/xiguifei-kitchen-api /usr/local/bin/xiguifei-kitchen-api
EXPOSE 8787
CMD ["xiguifei-kitchen-api"]
