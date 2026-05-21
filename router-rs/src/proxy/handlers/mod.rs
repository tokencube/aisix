pub mod audio;
pub mod auth_key;
pub mod chat_completions;
pub mod completions;
pub mod credits;
pub mod embeddings;
mod format_handler;
pub mod health;
pub mod images;
pub mod keys;
pub mod messages;
pub mod metrics;
pub mod models;
pub mod moderations;
pub(crate) mod openai_error;
pub mod responses;
pub mod usage;

pub(crate) use format_handler::{FormatHandlerAdapter, format_handler};
