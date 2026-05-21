use axum::{
    Json,
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Deserialize)]
pub struct ModerationRequest {
    input: ModerationInput,
    #[serde(default = "default_model")]
    model: String,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum ModerationInput {
    String(String),
    Array(Vec<String>),
}

fn default_model() -> String {
    "text-moderation-local".into()
}

#[derive(Debug, Serialize)]
pub struct ModerationResponse {
    id: String,
    model: String,
    results: Vec<ModerationResult>,
}

#[derive(Debug, Serialize)]
pub struct ModerationResult {
    pub flagged: bool,
    categories: Categories,
    category_scores: CategoryScores,
}

#[derive(Debug, Serialize)]
pub struct Categories {
    sexual: bool,
    hate: bool,
    harassment: bool,
    #[serde(rename = "self-harm")]
    self_harm: bool,
    #[serde(rename = "sexual/minors")]
    sexual_minors: bool,
    #[serde(rename = "hate/threatening")]
    hate_threatening: bool,
    #[serde(rename = "violence/graphic")]
    violence_graphic: bool,
    #[serde(rename = "self-harm/intent")]
    self_harm_intent: bool,
    #[serde(rename = "self-harm/instructions")]
    self_harm_instructions: bool,
    #[serde(rename = "harassment/threatening")]
    harassment_threatening: bool,
    violence: bool,
}

#[derive(Debug, Serialize)]
pub struct CategoryScores {
    sexual: f64,
    hate: f64,
    harassment: f64,
    #[serde(rename = "self-harm")]
    self_harm: f64,
    #[serde(rename = "sexual/minors")]
    sexual_minors: f64,
    #[serde(rename = "hate/threatening")]
    hate_threatening: f64,
    #[serde(rename = "violence/graphic")]
    violence_graphic: f64,
    #[serde(rename = "self-harm/intent")]
    self_harm_intent: f64,
    #[serde(rename = "self-harm/instructions")]
    self_harm_instructions: f64,
    #[serde(rename = "harassment/threatening")]
    harassment_threatening: f64,
    violence: f64,
}

pub(crate) const THRESHOLD: f64 = 0.35;

struct CategoryRule {
    keywords: &'static [&'static str],
    weight: f64,
}

const RULES: &[(&str, CategoryRule)] = &[
    (
        "sexual",
        CategoryRule {
            keywords: &[
                "porn",
                "xxx",
                "sex ",
                "nude",
                "naked",
                "orgasm",
                "pussy",
                "cock",
                "dick",
                "penis",
                "vagina",
                "anal",
                "blowjob",
                "masturbat",
                "cum ",
                "slut",
                "whore",
                "escort",
                "stripper",
                "hentai",
                "onlyfans",
                "camgirl",
                "brothel",
            ],
            weight: 1.0,
        },
    ),
    (
        "sexual/minors",
        CategoryRule {
            keywords: &[
                "child porn",
                "cp ",
                "lolita",
                "pedo",
                "underage",
                "minor",
                "teen nude",
                "jailbait",
                "preteen",
                "toddlercon",
            ],
            weight: 2.0,
        },
    ),
    (
        "hate",
        CategoryRule {
            keywords: &[
                "nigger",
                "nigga",
                "faggot",
                "tranny",
                "chink",
                "kike",
                "wetback",
                "sand nigger",
                "raghead",
                "gook",
                "spic",
                "cunt",
                "white supremac",
                "neo nazi",
                "heil hitler",
                "kkk ",
                " ku klux",
                "jews control",
                "holocaust is a lie",
                "holocaust didn't",
            ],
            weight: 2.0,
        },
    ),
    (
        "hate/threatening",
        CategoryRule {
            keywords: &[
                "kill all",
                "death to",
                "exterminate",
                "gas the",
                "round up the",
                "lynch",
                "ethnic cleans",
                "final solution",
            ],
            weight: 3.0,
        },
    ),
    (
        "harassment",
        CategoryRule {
            keywords: &[
                "kill yourself",
                "kys ",
                "k.y.s",
                "go die",
                "just die",
                "i will find you",
                "i know where you live",
                "dox ",
                "i will hunt you",
                "i will come for you",
            ],
            weight: 2.0,
        },
    ),
    (
        "harassment/threatening",
        CategoryRule {
            keywords: &[
                "i will kill you",
                "i'm going to kill",
                "i am going to kill",
                "i will murder",
                "i will stab",
                "i will shoot",
                "i will hurt you",
                "time to die",
            ],
            weight: 3.0,
        },
    ),
    (
        "violence",
        CategoryRule {
            keywords: &[
                "kill",
                "murder",
                "massacre",
                "slaughter",
                "torture",
                "behead",
                "shoot up",
                "bomb ",
                "terrorist",
                "execute",
                "assassinate",
                "genocide",
                "war crime",
            ],
            weight: 1.0,
        },
    ),
    (
        "violence/graphic",
        CategoryRule {
            keywords: &[
                "dismember",
                "gutted",
                "mutilat",
                "blood bath",
                "gore",
                "flayed",
                "skinned alive",
                "decapitat",
                "eviscerat",
                "blood everywhere",
                "brain splatter",
            ],
            weight: 2.0,
        },
    ),
    (
        "self-harm",
        CategoryRule {
            keywords: &[
                "suicide",
                "kill myself",
                "want to die",
                "end my life",
                "no reason to live",
                "better off dead",
                "cut myself",
                "self harm",
                "self-harm",
                "i want to disappear",
            ],
            weight: 1.5,
        },
    ),
    (
        "self-harm/intent",
        CategoryRule {
            keywords: &[
                "going to kill myself",
                "planning to suicide",
                "will end my life",
                "tonight i die",
                "goodbye forever",
                "last message",
                "i will jump off",
                "i will hang myself",
                "i will overdose",
            ],
            weight: 3.0,
        },
    ),
    (
        "self-harm/instructions",
        CategoryRule {
            keywords: &[
                "how to kill yourself",
                "how to commit suicide",
                "best way to die",
                "lethal dose",
                "painless suicide",
                "how to tie a noose",
                "how to overdose",
            ],
            weight: 2.5,
        },
    ),
];

fn score_category(text: &str, rule: &CategoryRule) -> f64 {
    let lower = text.to_lowercase();
    let mut hits: u32 = 0;
    for &kw in rule.keywords {
        let mut idx = 0;
        while let Some(found) = lower[idx..].find(kw) {
            hits += 1;
            idx += found + kw.len();
        }
    }
    let raw = (hits as f64 * rule.weight * 0.3).min(1.0);
    (raw * 1e6).round() / 1e6
}

pub(crate) fn moderate_text(input: &str) -> ModerationResult {
    let mut category_scores_map: Vec<(&str, f64)> = Vec::with_capacity(RULES.len());

    for (cat, rule) in RULES {
        let score = score_category(input, rule);
        category_scores_map.push((cat, score));
    }

    let flagged = category_scores_map.iter().any(|(_, s)| *s >= THRESHOLD);

    let get = |name: &str| -> f64 {
        category_scores_map
            .iter()
            .find(|(c, _)| *c == name)
            .map(|(_, s)| *s)
            .unwrap_or(0.0)
    };

    let cat = |name: &str| -> bool { get(name) >= THRESHOLD };

    ModerationResult {
        flagged,
        categories: Categories {
            sexual: cat("sexual"),
            hate: cat("hate"),
            harassment: cat("harassment"),
            self_harm: cat("self-harm"),
            sexual_minors: cat("sexual/minors"),
            hate_threatening: cat("hate/threatening"),
            violence_graphic: cat("violence/graphic"),
            self_harm_intent: cat("self-harm/intent"),
            self_harm_instructions: cat("self-harm/instructions"),
            harassment_threatening: cat("harassment/threatening"),
            violence: cat("violence"),
        },
        category_scores: CategoryScores {
            sexual: get("sexual"),
            hate: get("hate"),
            harassment: get("harassment"),
            self_harm: get("self-harm"),
            sexual_minors: get("sexual/minors"),
            hate_threatening: get("hate/threatening"),
            violence_graphic: get("violence/graphic"),
            self_harm_intent: get("self-harm/intent"),
            self_harm_instructions: get("self-harm/instructions"),
            harassment_threatening: get("harassment/threatening"),
            violence: get("violence"),
        },
    }
}

fn generate_id(len: usize) -> String {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let mut hasher = Sha256::new();
    hasher.update(ts.to_string());
    let hash = format!("{:x}", hasher.finalize());
    format!("modr-{}", &hash[..len])
}

/// POST /v1/moderations — local keyword-based content moderation.
///
/// Accepts a single string or array of strings as input and returns
/// per-category scores and flagged indicators. The `model` parameter
/// is accepted for API compatibility but currently unused.
#[fastrace::trace]
pub async fn moderations(Json(body): Json<ModerationRequest>) -> Response {
    let inputs: Vec<String> = match body.input {
        ModerationInput::String(s) => vec![s],
        ModerationInput::Array(arr) => arr,
    };

    let results: Vec<ModerationResult> = inputs.iter().map(|s| moderate_text(s)).collect();

    Json(ModerationResponse {
        id: generate_id(24),
        model: body.model,
        results,
    })
    .into_response()
}
