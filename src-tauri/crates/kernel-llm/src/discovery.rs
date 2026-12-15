//! Provider model discovery: listing URLs, `/models` parsing, effort and protocol
//! inference, and live fetching.
//!
//! The public entry points live in focused submodules and are re-exported here so
//! existing `discovery::...` call sites stay unchanged.

mod efforts;
mod fetch;
mod fields;
mod parse;
mod protocol;
mod urls;

#[cfg(test)]
mod tests;

pub use fetch::fetch_provider_models;
pub use parse::parse_provider_models_json;
pub use urls::model_listing_urls;
