#[cfg(test)]
#[path = "lab_tests.rs"]
mod tests;

use crate::{
    lab_store::*, wait_for_turn_cancel, DispatchOutput, StudyToolContext, StudyUiEffect, ToolError,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabTestRequest {
    pub request_id: String,
    pub notebook_id: String,
    pub lab: Lab,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Check {
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Log {
    pub level: String,
    pub message: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabTestResult {
    pub ok: bool,
    pub passed: usize,
    pub failed: usize,
    pub assertions: Vec<Check>,
    pub runtime_errors: Vec<String>,
    pub console_logs: Vec<Log>,
    pub layout_issues: Vec<String>,
    pub canvas_checks: Vec<Check>,
    pub duration_ms: f64,
}

impl LabTestResult {
    // Preserve valid JSON under the model's inline budget, including on a log storm.
    fn report(mut self) -> Result<String, ToolError> {
        self.ok &= self.failed == 0
            && self.runtime_errors.is_empty()
            && self.layout_issues.is_empty()
            && self
                .canvas_checks
                .iter()
                .chain(&self.assertions)
                .all(|c| c.ok);
        self.assertions.sort_by_key(|a| a.ok);
        loop {
            let s = encode(&self)?;
            if s.len() <= crate::DEFAULT_MAX_INLINE_CHARS {
                return Ok(s);
            }
            if !self.console_logs.is_empty() {
                self.console_logs.truncate(self.console_logs.len() / 2);
            } else if !self.assertions.is_empty() {
                self.assertions.truncate(self.assertions.len() / 2);
            } else if !self.canvas_checks.is_empty() {
                self.canvas_checks.truncate(self.canvas_checks.len() / 2);
            } else if !self.layout_issues.is_empty() {
                self.layout_issues.truncate(self.layout_issues.len() / 2);
            } else {
                self.runtime_errors.truncate(self.runtime_errors.len() / 2);
            }
        }
    }
}

#[derive(Default)]
pub struct LabTestGate {
    pending: Mutex<HashMap<String, oneshot::Sender<LabTestResult>>>,
}

pub struct LabSession {
    pub gate: Arc<LabTestGate>,
    pub send: Box<dyn Fn(LabTestRequest) -> bool + Send + Sync>,
    pub close: Box<dyn Fn(String) + Send + Sync>,
}

// Dropping a cancelled turn future must also retire the request.
struct Pending<'a>(&'a LabSession, String);
impl Drop for Pending<'_> {
    fn drop(&mut self) {
        if self
            .0
            .gate
            .pending
            .lock()
            .unwrap()
            .remove(&self.1)
            .is_some()
        {
            (self.0.close)(self.1.clone());
        }
    }
}

impl LabTestGate {
    pub fn resolve(&self, id: &str, result: LabTestResult) -> Result<(), String> {
        self.pending
            .lock()
            .unwrap()
            .remove(id)
            .ok_or("实验测试已结束")?
            .send(result)
            .map_err(|_| "实验测试已取消".into())
    }
}

impl LabSession {
    async fn run(
        &self,
        ctx: &StudyToolContext,
        lab: Lab,
        timeout: Duration,
    ) -> Result<String, ToolError> {
        let notebook_id = ctx.document.read().await.id.clone();
        let request_id = Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();
        if ctx.cancel.as_ref().is_some_and(|c| c.is_cancelled()) {
            return Err(crate::turn_cancelled_error("LAB_CANCELLED"));
        }
        self.gate
            .pending
            .lock()
            .unwrap()
            .insert(request_id.clone(), tx);
        let _pending = Pending(self, request_id.clone());
        if !(self.send)(LabTestRequest {
            request_id,
            notebook_id,
            lab,
        }) {
            return Err(ToolError::ExecutionFailed("LAB_TEST_UNAVAILABLE".into()));
        }
        tokio::select! {
            biased;
            _ = wait_for_turn_cancel(ctx) => Err(crate::turn_cancelled_error("LAB_CANCELLED")),
            result = tokio::time::timeout(timeout,rx) => match result {
                Ok(Ok(result)) => result.report(),
                Ok(Err(_)) => Err(ToolError::ExecutionFailed("LAB_TEST_CLOSED".into())),
                Err(_) => LabTestResult {runtime_errors:vec!["LAB_TEST_TIMEOUT".into()], duration_ms:timeout.as_secs_f64()*1000., ..Default::default()}.report(),
            }
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Upsert {
    lab_id: Option<String>,
    title: String,
    description: Option<String>,
    script: String,
    style: Option<String>,
    tests: Option<String>,
    open: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Read {
    lab_id: Option<String>,
    file: Option<String>,
    offset: Option<usize>,
}

fn parse<T: serde::de::DeserializeOwned>(args: &Value) -> Result<T, ToolError> {
    serde_json::from_value(args.clone()).map_err(|e| ToolError::InvalidArgs(e.to_string()))
}
fn encode(value: impl Serialize) -> Result<String, ToolError> {
    serde_json::to_string(&value).map_err(|e| ToolError::ExecutionFailed(e.to_string()))
}

pub(super) async fn dispatch(
    name: &str,
    args: &Value,
    ctx: &StudyToolContext,
) -> Result<DispatchOutput, ToolError> {
    if ctx.prefetch {
        return Err(ToolError::InvalidArgs("LAB_PREFETCH_DENIED".into()));
    }
    let session = ctx
        .lab
        .as_ref()
        .ok_or_else(|| ToolError::InvalidArgs("LAB_UNAVAILABLE: 当前回合不能运行实验".into()))?;
    let root = ctx.workspace_root.clone();
    let content = match name {
        "lab_upsert" => {
            let input: Upsert = parse(args)?;
            let id = input
                .lab_id
                .unwrap_or_else(|| format!("lab-{}", Uuid::new_v4().simple()));
            let m = update(root, id, move |_, id| {
                Ok(Lab {
                    manifest: LabManifest {
                        lab_id: id.into(),
                        title: input.title.trim().into(),
                        description: input.description.unwrap_or_default(),
                        updated_at: String::new(),
                    },
                    script: input.script,
                    style: input.style.unwrap_or_default(),
                    tests: input.tests.unwrap_or_default(),
                })
            })
            .await?;
            let out = encode(&m)?;
            return Ok(DispatchOutput::step(
                out,
                input.open.unwrap_or(true).then(|| StudyUiEffect::OpenLab {
                    lab_id: m.lab_id,
                    title: m.title,
                    reason: "交互实验已保存".into(),
                }),
            ));
        }
        "lab_patch" => {
            let manifest = patch(root, parse(args)?).await?;
            return Ok(DispatchOutput::step(
                encode(&manifest)?,
                Some(StudyUiEffect::LabUpdated {
                    lab_id: manifest.lab_id,
                }),
            ));
        }
        "lab_read" => {
            let input: Read = parse(args)?;
            let offset = input.offset.unwrap_or_default();
            if let Some(id) = input.lab_id {
                let lab = lab_read(root, id).await?;
                if let Some(file) = input.file {
                    let source = match file.as_str() {
                        "script" => lab.script,
                        "style" => lab.style,
                        "tests" => lab.tests,
                        _ => {
                            return Err(ToolError::InvalidArgs(
                                "file 仅允许 script/style/tests".into(),
                            ))
                        }
                    };
                    let text: String = source.chars().skip(offset).take(3800).collect();
                    let end = offset.saturating_add(text.chars().count());
                    encode(
                        json!({"file":file,"text":text,"nextOffset":(end<source.chars().count()).then_some(end)}),
                    )?
                } else {
                    let full = encode(&lab)?;
                    if full.chars().count() <= crate::DEFAULT_MAX_INLINE_CHARS {
                        full
                    } else {
                        encode(
                            json!({"manifest":lab.manifest,"readByFile":"源码较长，指定 file=script/style/tests 和 offset=0 分段读取，后续传 nextOffset"}),
                        )?
                    }
                }
            } else {
                let all = lab_list(root).await?;
                let mut entries = vec![];
                let mut budget = crate::DEFAULT_MAX_INLINE_CHARS - 128;
                for m in all.iter().skip(offset) {
                    let size = encode(m)?.chars().count() + 1;
                    if size > budget && !entries.is_empty() {
                        break;
                    }
                    entries.push(m);
                    budget = budget.saturating_sub(size);
                }
                let end = offset.saturating_add(entries.len());
                encode(json!({"labs":entries,"nextOffset":(end<all.len()).then_some(end)}))?
            }
        }
        "lab_run_tests" => {
            let id = args["labId"]
                .as_str()
                .ok_or_else(|| ToolError::InvalidArgs("缺少 labId".into()))?;
            session
                .run(
                    ctx,
                    lab_read(root, id.into()).await?,
                    Duration::from_secs(15),
                )
                .await?
        }
        _ => return Err(ToolError::UnknownTool(name.into())),
    };
    Ok(DispatchOutput::step(content, None))
}
