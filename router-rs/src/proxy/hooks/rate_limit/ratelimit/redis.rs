//! Redis-backed distributed rate limiter for multi-instance deployments.
//!
//! Uses Redis INCR + EXPIRE for atomic fixed-window counting.
//! Keys are partitioned by time window: `rl:{logical_key}:{window_start_ts}`

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use async_trait::async_trait;
use redis::AsyncCommands;

use super::{RateLimitError, RateLimitInfo, RateLimitRule, RateLimiter};

pub struct RedisRateLimiter {
    client: redis::Client,
}

impl RedisRateLimiter {
    pub fn new(url: &str) -> Result<Self, redis::RedisError> {
        Ok(Self {
            client: redis::Client::open(url)?,
        })
    }

    async fn conn(&self) -> Result<redis::aio::MultiplexedConnection, RateLimitError> {
        self.client
            .get_multiplexed_async_connection()
            .await
            .map_err(|e| RateLimitError::Internal(format!("redis connection: {e}")))
    }

    fn redis_key(logical_key: &str, window_start: u64) -> String {
        format!("rl:{logical_key}:{window_start}")
    }

    fn window_bounds(window_secs: u64) -> (u64, u64) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let start = (now / window_secs) * window_secs;
        (start, start + window_secs)
    }

    fn unix_to_instant(unix: u64) -> Instant {
        let now_instant = Instant::now();
        let now_unix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        if unix >= now_unix {
            now_instant + Duration::from_secs(unix - now_unix)
        } else {
            now_instant - Duration::from_secs(now_unix - unix)
        }
    }
}

#[async_trait]
impl RateLimiter for RedisRateLimiter {
    async fn incoming(
        &self,
        key: &str,
        rule: RateLimitRule,
        cost: u64,
        commit: bool,
    ) -> Result<RateLimitInfo, RateLimitError> {
        let (window_start, reset_at_unix) = Self::window_bounds(rule.window_secs);
        let redis_key = Self::redis_key(key, window_start);
        let mut conn = self.conn().await?;

        if commit {
            let count: u64 = conn
                .incr(&redis_key, cost)
                .await
                .map_err(|e| RateLimitError::Internal(format!("redis INCR: {e}")))?;

            if count <= cost {
                let _: () = conn
                    .expire(&redis_key, rule.window_secs as i64)
                    .await
                    .map_err(|e| RateLimitError::Internal(format!("redis EXPIRE: {e}")))?;
            }

            if count > rule.limit {
                let now = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs();
                Err(RateLimitError::Exceeded(RateLimitInfo {
                    limit: rule.limit,
                    remaining: 0,
                    reset_at: Self::unix_to_instant(reset_at_unix),
                    window_start: Self::unix_to_instant(window_start),
                    retry_after: Some(Duration::from_secs(reset_at_unix.saturating_sub(now))),
                }))
            } else {
                Ok(RateLimitInfo {
                    limit: rule.limit,
                    remaining: rule.limit.saturating_sub(count),
                    reset_at: Self::unix_to_instant(reset_at_unix),
                    window_start: Self::unix_to_instant(window_start),
                    retry_after: None,
                })
            }
        } else {
            let count: Option<u64> = conn
                .get(&redis_key)
                .await
                .map_err(|e| RateLimitError::Internal(format!("redis GET: {e}")))?;

            let current = count.unwrap_or(0);
            if current >= rule.limit {
                let now = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs();
                Err(RateLimitError::Exceeded(RateLimitInfo {
                    limit: rule.limit,
                    remaining: 0,
                    reset_at: Self::unix_to_instant(reset_at_unix),
                    window_start: Self::unix_to_instant(window_start),
                    retry_after: Some(Duration::from_secs(reset_at_unix.saturating_sub(now))),
                }))
            } else {
                Ok(RateLimitInfo {
                    limit: rule.limit,
                    remaining: rule.limit.saturating_sub(current),
                    reset_at: Self::unix_to_instant(reset_at_unix),
                    window_start: Self::unix_to_instant(window_start),
                    retry_after: None,
                })
            }
        }
    }
}
