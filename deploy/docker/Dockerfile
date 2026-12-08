# syntax=docker/dockerfile:1.7
#
# One Dockerfile for all three Go services of the anti-fraud backend.
# Build context is the repository root; pick the service with SERVICE:
#
#   docker build -f deploy/docker/Dockerfile --build-arg SERVICE=accounts     -t accounts-service .
#   docker build -f deploy/docker/Dockerfile --build-arg SERVICE=transactions -t transactions-service .
#   docker build -f deploy/docker/Dockerfile --build-arg SERVICE=scoring      -t scoring-service .
#
# Stage 1 compiles a static binary (CGO off, SQL migrations and tzdata are
# embedded by the code). Stage 2 is distroless/static: no shell, no package
# manager, runs as UID 65532 (nonroot) and works on a read-only root file system.

ARG GO_VERSION=1.25
ARG RUNTIME_IMAGE=gcr.io/distroless/static-debian12:nonroot

FROM golang:${GO_VERSION}-alpine AS build
ARG SERVICE
RUN test -n "${SERVICE}" || (echo "build-arg SERVICE is required: accounts | transactions | scoring" && false)
WORKDIR /src/backend

# Dependencies first: this layer is cached until go.mod/go.sum change.
COPY backend/go.mod backend/go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

COPY backend/ ./
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -trimpath \
      -ldflags="-s -w" \
      -o /out/app ./services/${SERVICE}/cmd/${SERVICE}

# The runtime image is pinned by the RUNTIME_IMAGE build-arg above.
# hadolint ignore=DL3006
FROM ${RUNTIME_IMAGE}
ARG SERVICE
ARG VERSION=dev
LABEL org.opencontainers.image.title="${SERVICE}-service" \
      org.opencontainers.image.source="https://github.com/IliasGalikhanov/amlens-cloud" \
      org.opencontainers.image.revision="${VERSION}"
COPY --from=build /out/app /app
USER 65532:65532
EXPOSE 8080
ENV HTTP_ADDR=:8080
ENTRYPOINT ["/app"]
