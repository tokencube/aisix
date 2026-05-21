# Stage 1: Build admin UI
FROM node:lts-slim AS ui-builder
RUN corepack enable pnpm
WORKDIR /app
COPY crates/admin-ui/ui/package.json crates/admin-ui/ui/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY crates/admin-ui/ui/ ./
RUN pnpm build

# Stage 2: Build Rust binary
FROM rust:bookworm AS builder
RUN apt-get update && apt-get install -y protobuf-compiler pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src/ src/
COPY build.rs ./
COPY migrations/ migrations/
COPY crates/ crates/
COPY --from=ui-builder /ui-dist crates/admin-ui/ui-dist
RUN cargo build --locked --release

# Stage 3: Runtime (Google Distroless — minimal CVE surface)
# cc-debian12 already includes OpenSSL, CA certificates, and tzdata.
FROM gcr.io/distroless/cc-debian12:nonroot

COPY --from=builder /app/target/release/aisix /usr/local/bin/aisix
COPY config.yaml /etc/aisix/config.yaml

EXPOSE 3000 3001
WORKDIR /etc/aisix
ENTRYPOINT ["aisix"]
