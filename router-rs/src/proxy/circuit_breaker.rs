use std::time::{Duration, Instant};

use dashmap::DashMap;
use log::{info, warn};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Closed,
    Open,
    HalfOpen,
}

struct Entry {
    state: State,
    failures: u32,
    opened_at: Option<Instant>,
}

pub struct CircuitBreaker {
    entries: DashMap<String, Entry>,
    failure_threshold: u32,
    recovery_timeout: Duration,
}

impl CircuitBreaker {
    pub fn new(failure_threshold: u32, recovery_timeout: Duration) -> Self {
        Self {
            entries: DashMap::new(),
            failure_threshold,
            recovery_timeout,
        }
    }

    pub fn allow(&self, provider: &str) -> bool {
        let mut entry = self.entries.entry(provider.to_string()).or_insert(Entry {
            state: State::Closed,
            failures: 0,
            opened_at: None,
        });

        match entry.state {
            State::Closed => true,
            State::Open => {
                if let Some(opened_at) = entry.opened_at {
                    if opened_at.elapsed() >= self.recovery_timeout {
                        info!(
                            "circuit breaker HALF-OPEN for provider '{}'",
                            provider
                        );
                        entry.state = State::HalfOpen;
                        entry.opened_at = None;
                        return true;
                    }
                }
                false
            }
            State::HalfOpen => true,
        }
    }

    pub fn is_open(&self, provider: &str) -> bool {
        !self.allow(provider)
    }

    pub fn record_success(&self, provider: &str) {
        self.entries.insert(
            provider.to_string(),
            Entry {
                state: State::Closed,
                failures: 0,
                opened_at: None,
            },
        );
    }

    pub fn record_failure(&self, provider: &str) {
        let mut entry = self.entries.entry(provider.to_string()).or_insert(Entry {
            state: State::Closed,
            failures: 0,
            opened_at: None,
        });

        entry.failures += 1;

        if entry.state == State::HalfOpen || entry.failures >= self.failure_threshold {
            if entry.state != State::Open {
                warn!(
                    "circuit breaker OPEN for provider '{}' after {} consecutive failures",
                    provider, entry.failures
                );
            }
            entry.state = State::Open;
            entry.opened_at = Some(Instant::now());
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::CircuitBreaker;

    fn breaker() -> CircuitBreaker {
        CircuitBreaker::new(3, Duration::from_millis(50))
    }

    #[test]
    fn allows_requests_when_closed() {
        let cb = breaker();
        assert!(cb.allow("test-provider"));
    }

    #[test]
    fn opens_after_consecutive_failures() {
        let cb = breaker();

        cb.record_failure("test-provider");
        cb.record_failure("test-provider");
        assert!(cb.allow("test-provider"));
        cb.record_failure("test-provider");
        assert!(!cb.allow("test-provider"));
    }

    #[test]
    fn transitions_to_half_open_after_timeout() {
        let cb = CircuitBreaker::new(1, Duration::from_millis(10));

        cb.record_failure("test-provider");
        assert!(!cb.allow("test-provider"));

        std::thread::sleep(Duration::from_millis(20));
        assert!(cb.allow("test-provider"));
    }

    #[test]
    fn half_open_success_closes_circuit() {
        let cb = CircuitBreaker::new(1, Duration::from_millis(10));

        cb.record_failure("test-provider");
        std::thread::sleep(Duration::from_millis(20));
        assert!(cb.allow("test-provider"));

        cb.record_success("test-provider");
        assert!(cb.allow("test-provider"));
    }

    #[test]
    fn half_open_failure_reopens_circuit() {
        let cb = CircuitBreaker::new(2, Duration::from_millis(10));

        cb.record_failure("test-provider");
        cb.record_failure("test-provider");
        assert!(!cb.allow("test-provider"));

        std::thread::sleep(Duration::from_millis(20));
        assert!(cb.allow("test-provider"));

        cb.record_failure("test-provider");
        assert!(!cb.allow("test-provider"));
    }

    #[test]
    fn independent_circuits_per_provider() {
        let cb = CircuitBreaker::new(1, Duration::from_millis(10));

        cb.record_failure("provider-a");
        assert!(!cb.allow("provider-a"));
        assert!(cb.allow("provider-b"));
    }

    #[test]
    fn record_success_resets_failure_count() {
        let cb = CircuitBreaker::new(3, Duration::from_millis(50));

        cb.record_failure("test-provider");
        cb.record_failure("test-provider");
        cb.record_success("test-provider");

        cb.record_failure("test-provider");
        cb.record_failure("test-provider");
        assert!(cb.allow("test-provider"));
    }

    #[test]
    fn is_open_returns_correct_state() {
        let cb = CircuitBreaker::new(1, Duration::from_millis(10));

        assert!(!cb.is_open("test-provider"));
        cb.record_failure("test-provider");
        assert!(cb.is_open("test-provider"));
    }
}
