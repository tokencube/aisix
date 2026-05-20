use serde::{Deserialize, Serialize};

use crate::providers::macros::provider;

pub const IDENTIFIER: &str = "deepseek";

#[derive(Debug, Clone, Serialize, Deserialize, utoipa::ToSchema)]
pub struct DeepSeekProviderConfig {
    pub api_key: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub api_base: Option<String>,
}

provider!(DeepSeek {
    display_name: "deepseek",
    base_url: "https://api.deepseek.com",
    auth: bearer,
});

impl crate::traits::ImageGenTransform for DeepSeek {}
impl crate::traits::TtsTransform for DeepSeek {}
impl crate::traits::SttTransform for DeepSeek {}

impl crate::traits::ProviderCapabilities for DeepSeek {
    fn as_image_gen_transform(&self) -> Option<&dyn crate::traits::ImageGenTransform> {
        Some(self)
    }

    fn as_tts_transform(&self) -> Option<&dyn crate::traits::TtsTransform> {
        Some(self)
    }

    fn as_stt_transform(&self) -> Option<&dyn crate::traits::SttTransform> {
        Some(self)
    }
}
