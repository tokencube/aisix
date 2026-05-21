mod admin;
pub mod billing_types;
pub mod config;
pub mod db;
mod proxy;
pub mod utils;

pub mod gateway {
    pub use aisix_llm::*;
}

pub mod guardrail {
    pub use aisix_guardrail::*;
}

use std::{fmt::Debug, sync::Arc, time::Duration};

use anyhow::{Context, Result, anyhow};
use axum::Router;
use clap::Parser;
use log::{error, info};
use metrics_exporter_prometheus::PrometheusBuilder;
use tokio::{select, sync::oneshot};

use crate::proxy::{RedisRateLimiter, circuit_breaker::CircuitBreaker, ratelimit};

/// Git hash of the aisix core at build time.
pub const GIT_HASH: &str = env!("VERGEN_GIT_SHA");

fn long_version() -> &'static str {
    concat!(env!("CARGO_PKG_VERSION"), " (", env!("VERGEN_GIT_SHA"), ")",)
}

/// Command-line arguments for the aisix core binary.
#[derive(Parser, Debug)]
#[command(version = env!("CARGO_PKG_VERSION"), long_version = long_version())]
pub struct Args {
    /// Path to the configuration file
    #[arg(short, long)]
    pub config: Option<String>,
}

/// Run the full aisix gateway with the given config file path.
///
/// Initialises observability, loads config, starts proxy and admin servers,
/// and blocks until a signal is received or a server error occurs.
pub async fn run(config_file: Option<String>) -> Result<()> {
    // Initialize logging + tracing (no OTLP metrics — we use Prometheus).
    let (log_tx, log_shutdown_handle) =
        utils::observability::init_observability_log().context("failed to initialize logging")?;
    let (trace_tx, trace_shutdown_handle) =
        utils::observability::init_observability_trace(None, None)
            .context("failed to initialize tracing")?;

    let ob_shutdown_signal = utils::observability::shutdown_handler(|| async move {
        let _ = trace_tx.send(());
        let _ = trace_shutdown_handle.await;
        let _ = log_tx.send(());
        let _ = log_shutdown_handle.await;
    })
    .0;
    let ob_shutdown_task = tokio::spawn(async {}); // placeholder, real shutdown handled above

    let config = match config::load(config_file).context("failed to load configuration") {
        Ok(c) => Arc::new(c),
        Err(e) => {
            let _ = ob_shutdown_signal.send(());
            let _ = ob_shutdown_task.await;
            return Err(e);
        }
    };
    run_with_config(config, ob_shutdown_signal, ob_shutdown_task).await
}

/// Run the full aisix gateway with a pre-built [`config::Config`].
///
/// This variant is intended for embedders that need to modify the configuration
/// (e.g. override etcd hosts from environment variables) before starting the
/// gateway.  Observability must already be initialised by the caller.
pub async fn run_with_config(
    config: Arc<config::Config>,
    ob_shutdown_signal: oneshot::Sender<()>,
    ob_shutdown_task: tokio::task::JoinHandle<()>,
) -> Result<()> {
    let config_provider = config::create_provider(&config)
        .await
        .context("failed to create config provider")?;
    run_with_provider(
        config,
        config_provider,
        ob_shutdown_signal,
        ob_shutdown_task,
    )
    .await
}

/// Run the full aisix gateway with an already-constructed [`config::ConfigProvider`].
///
/// This variant is intended for embedders that need to supply a custom config
/// provider.  Observability must already be initialised by the caller.
pub async fn run_with_provider(
    config: Arc<config::Config>,
    config_provider: Arc<dyn config::ConfigProvider>,
    ob_shutdown_signal: oneshot::Sender<()>,
    ob_shutdown_task: tokio::task::JoinHandle<()>,
) -> Result<()> {
    let resources =
        Arc::new(config::entities::ResourceRegistry::new(config_provider.clone()).await);
    let message_history_storage = db::create_message_history_storage(&config.database)
        .await
        .context("failed to create message history storage")?;

    let gateway = Arc::new(gateway::Gateway::new(
        gateway::providers::default_provider_registry()
            .context("failed to build default gateway provider registry")?,
    ));

    let billing = db::billing::create_billing_provider(&config.database, &config.stripe)
        .await
        .context("failed to create billing provider")?;

    let circuit_breaker = Arc::new(CircuitBreaker::new(5, Duration::from_secs(30)));

    // Install Prometheus metrics recorder and describe standard metrics.
    let prometheus_handle = PrometheusBuilder::new()
        .install_recorder()
        .context("failed to install Prometheus metrics recorder")?;
    crate::utils::metrics::describe_metrics();

    if !config.redis.url.is_empty() {
        match RedisRateLimiter::new(&config.redis.url) {
            Ok(limiter) => {
                ratelimit::init_rate_limiter(Arc::new(limiter));
                info!("initialised Redis rate limiter: {}", config.redis.url);
            }
            Err(e) => {
                error!("failed to create Redis rate limiter, using in-memory fallback: {e}");
            }
        }
    }

    let proxy_router = proxy::create_router(proxy::AppState::new(
        config.clone(),
        config_provider.clone(),
        resources.clone(),
        gateway,
        message_history_storage,
        billing.clone(),
        circuit_breaker,
        prometheus_handle,
    ))
    .context("failed to create proxy router")?;

    let res = select! {
        res = tokio::signal::ctrl_c() =>
            res.context("failed to listen for shutdown signal"),
        res = serve_proxy(config.clone(), proxy_router.clone()) =>
            res.context("proxy server error"),
        res = serve_admin(config.clone(), admin::AppState::with_billing(config, config_provider.clone(), resources, Some(proxy_router), billing)) =>
            res.context("admin server error"),
    };

    if let Err(ref e) = res {
        error!("{e:#}");
    }

    if let Err(e) = config_provider.shutdown().await {
        let err = e.context("config provider shutdown error");
        error!("{err:#}");
    }

    info!("Stopping, see you next time!");
    let _ = ob_shutdown_signal.send(());
    ob_shutdown_task
        .await
        .context("failed to shutdown observability")?;

    res
}

async fn serve_proxy(config: Arc<config::Config>, router: Router) -> Result<()> {
    serve(
        "Proxy",
        config.server.proxy.listen,
        &config.server.proxy.tls,
        router,
    )
    .await
}

async fn serve_admin(config: Arc<config::Config>, state: admin::AppState) -> Result<()> {
    serve(
        "Admin",
        config.server.admin.listen,
        &config.server.admin.tls,
        admin::create_router(state).context("failed to create admin router")?,
    )
    .await
}

async fn serve(
    name: &str,
    addr: std::net::SocketAddr,
    tls: &config::ServerCommonTls,
    router: Router,
) -> Result<()> {
    if tls.enabled {
        let Some(cert) = tls.cert_file.as_deref() else {
            return Err(anyhow!(
                "{} TLS cert_file is required when TLS is enabled",
                name
            ));
        };

        if !std::path::Path::new(cert).exists() {
            return Err(anyhow!("{} TLS cert_file '{}' does not exist", name, cert));
        }

        let Some(key) = tls.key_file.as_deref() else {
            return Err(anyhow!(
                "{} TLS key_file is required when TLS is enabled",
                name
            ));
        };

        if !std::path::Path::new(key).exists() {
            return Err(anyhow!("{} TLS key_file '{}' does not exist", name, key));
        }

        info!("{} API listening on https://{}", name, addr);
        let tls_config = axum_server::tls_openssl::OpenSSLConfig::from_pem_file(cert, key)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e.to_string()))?;
        axum_server::bind_openssl(addr, tls_config)
            .serve(router.into_make_service_with_connect_info::<std::net::SocketAddr>())
            .await?;
    } else {
        let listener = tokio::net::TcpListener::bind(addr).await?;
        info!("{} API listening on http://{}", name, addr);
        axum::serve(
            listener,
            router.into_make_service_with_connect_info::<std::net::SocketAddr>(),
        )
        .await?;
    }

    Ok(())
}
