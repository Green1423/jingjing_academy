use super::*;
use crate::{test_ctx, TeachingMode, ToolEngine, ToolRole};
use tokio_util::sync::CancellationToken;

fn ctx() -> StudyToolContext {
    test_ctx(
        &std::env::temp_dir().join(format!("jj-lab-{}", Uuid::new_v4())),
        false,
    )
}

#[tokio::test]
async fn labs_respect_role_schemas_execution_and_prefetch() {
    let mut context = ctx();
    let engine = ToolEngine::default();
    for name in ["lab_upsert", "lab_patch", "lab_read", "lab_run_tests"] {
        for role in [
            ToolRole::Teacher,
            ToolRole::TeachingBranch,
            ToolRole::ConciergeExam,
            ToolRole::ConciergeSystem,
            ToolRole::ConciergeAcademic,
            ToolRole::Prefetch,
            ToolRole::StepFollowup,
        ] {
            let allowed = matches!(role, ToolRole::Teacher | ToolRole::TeachingBranch);
            for mode in [
                TeachingMode::GeneralChat,
                TeachingMode::MathStep,
                TeachingMode::CanvasStep,
                TeachingMode::MindmapStep,
                TeachingMode::SlideStep,
                TeachingMode::SocraticDrill,
                TeachingMode::PaperReading,
                TeachingMode::ExamMode,
                TeachingMode::FlashcardMode,
                TeachingMode::Concierge,
            ] {
                let visible = engine
                    .schemas_for_role(mode, role)
                    .iter()
                    .any(|t| t.name == name);
                assert_eq!(visible, allowed && mode != TeachingMode::Concierge);
                if !visible {
                    let result = engine
                        .execute_one_allowed_for_role("test", name, "{}", &context, mode, role)
                        .await;
                    assert!(result.is_error && result.content.contains("TOOL_NOT_ALLOWED"));
                }
            }
        }
        context.prefetch = true;
        let out = engine.execute_one("test", name, "{}", &context).await;
        assert!(out.is_error && out.content.contains("LAB_PREFETCH_DENIED"));
        context.prefetch = false;
        assert_eq!(crate::mainline_file_or_step_tool(name), name != "lab_read");
    }
    assert!(!context.workspace_root.join("labs").exists());
    std::fs::remove_dir_all(context.workspace_root).unwrap();
}

#[tokio::test]
async fn lab_file_roundtrip_patch_limits_and_scope() {
    for id in [
        "",
        "..",
        "x/y",
        r"x\y",
        " x",
        "a.",
        "a:b",
        "中文",
        "AUX",
        "con",
        "COM9",
        &"x".repeat(65),
    ] {
        assert!(validate_lab_id(id).is_err(), "{id}");
    }
    assert!(validate_lab_id(&"A_7-".repeat(16)).is_ok());
    let context = ctx();
    let root = context.workspace_root.clone();
    let before = context.document.read().await.revision;
    let upsert = json!({"labId":"demo","title":"单摆","script":"function mount(){/*x x*/}","style":"a{}","tests":"t.ok(true)"});
    let created = dispatch("lab_upsert", &upsert, &context).await.unwrap();
    let wire = serde_json::to_value(created.ui_effect).unwrap();
    assert_eq!(wire["kind"], "open-lab");
    assert_eq!(wire["labId"], "demo");
    let list = dispatch("lab_read", &json!({}), &context).await.unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&list.content).unwrap()["labs"][0]["title"],
        "单摆"
    );
    for (old, new, all) in [
        ("gone", "ok", false),
        ("x", "ok", false),
        ("", "no", true),
        ("x", &"A".repeat(65536), true),
    ] {
        let args =
            json!({"labId":"demo","file":"script","oldText":old,"newText":new,"replaceAll":all});
        assert!(dispatch("lab_patch", &args, &context).await.is_err());
    }
    for (file, limit) in [("style", 65536), ("script", 131072), ("tests", 65536)] {
        let mut args = upsert.clone();
        args[file] = json!("鲸".repeat(limit / 3 + 1));
        assert!(dispatch("lab_upsert", &args, &context).await.is_err());
    }
    let args =
        json!({"labId":"demo","file":"script","oldText":"x","newText":"y","replaceAll":true});
    dispatch("lab_patch", &args, &context).await.unwrap();
    let lab = lab_read(root.clone(), "demo".into()).await.unwrap();
    assert_eq!(lab.script, "function mount(){/*y y*/}");
    assert_eq!(lab.style, "a{}");
    assert_eq!(lab.tests, "t.ok(true)");
    let mut large = upsert;
    large["script"] = json!("鲸".repeat(40000));
    large["open"] = json!(false);
    assert!(dispatch("lab_upsert", &large, &context)
        .await
        .unwrap()
        .ui_effect
        .is_none());
    let slice = dispatch(
        "lab_read",
        &json!({"labId":"demo","file":"script","offset":39999}),
        &context,
    )
    .await
    .unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&slice.content).unwrap()["text"],
        "鲸"
    );
    let extra = root.join("labs/demo/other.txt");
    std::fs::write(&extra, "not lab data").unwrap();
    assert!(lab_delete(root.clone(), "demo".into()).await.is_err());
    std::fs::remove_file(extra).unwrap();
    lab_delete(root.clone(), "demo".into()).await.unwrap();
    assert!(lab_list(root.clone()).await.unwrap().is_empty());
    assert_eq!(before, context.document.read().await.revision);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn report_keeps_failures_and_json_with_verbose_logs() {
    let result = LabTestResult {
        ok: true,
        assertions: (0..200)
            .map(|i| Check {
                ok: i != 199,
                message: format!("断言 {i} {}", "长".repeat(800)),
            })
            .collect(),
        console_logs: (0..200)
            .map(|_| Log {
                level: "log".into(),
                message: "鲸".repeat(2000),
            })
            .collect(),
        ..Default::default()
    };
    let json = result.report().unwrap();
    assert!(json.len() <= crate::DEFAULT_MAX_INLINE_CHARS);
    let decoded: LabTestResult = serde_json::from_str(&json).unwrap();
    assert!(!decoded.ok);
    assert!(decoded.assertions[0].message.starts_with("断言 199 "));
}

#[tokio::test]
async fn lab_gate_cleans_success_timeout_cancel_and_late_reply() {
    let mut context = ctx();
    let cancel = CancellationToken::new();
    context.cancel = Some(cancel.clone());
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let (done, mut aborted) = tokio::sync::mpsc::unbounded_channel();
    let gate = Arc::new(LabTestGate::default());
    context.lab = Some(LabSession {
        gate: gate.clone(),
        send: Box::new(move |request| tx.send(request).is_ok()),
        close: Box::new(move |id| done.send(id).unwrap()),
    });
    dispatch(
        "lab_upsert",
        &json!({"labId":"demo","title":"测试","script":"function mount(){}"}),
        &context,
    )
    .await
    .unwrap();
    let args = json!({"labId":"demo"});
    let run = dispatch("lab_run_tests", &args, &context);
    let reply = async {
        let request = rx.recv().await.unwrap();
        assert_eq!(request.lab.manifest.lab_id, "demo");
        assert_eq!(request.notebook_id, context.document.read().await.id);
        assert!(gate.resolve("unknown", Default::default()).is_err());
        gate.resolve(
            &request.request_id,
            LabTestResult {
                ok: true,
                passed: 2,
                ..Default::default()
            },
        )
        .unwrap();
        assert!(gate
            .resolve(&request.request_id, Default::default())
            .is_err());
    };
    let (result, ()) = tokio::join!(run, reply);
    let json: Value = serde_json::from_str(&result.unwrap().content).unwrap();
    assert_eq!(json["passed"], 2);
    assert!(aborted.try_recv().is_err());
    let session = context.lab.as_ref().unwrap();
    let lab = lab_read(context.workspace_root.clone(), "demo".into())
        .await
        .unwrap();
    let text = session
        .run(&context, lab.clone(), Duration::from_millis(5))
        .await
        .unwrap();
    assert!(text.contains("LAB_TEST_TIMEOUT"));
    assert_eq!(
        rx.recv().await.unwrap().request_id,
        aborted.recv().await.unwrap()
    );
    let (result, id) = tokio::join!(
        session.run(&context, lab.clone(), Duration::from_secs(1)),
        async {
            let request = rx.recv().await.unwrap();
            cancel.cancel();
            request.request_id
        }
    );
    assert!(result.unwrap_err().to_string().contains("LAB_CANCELLED"));
    assert_eq!(aborted.recv().await.unwrap(), id);
    assert!(gate.resolve(&id, Default::default()).is_err());
    assert!(session
        .run(&context, lab, Duration::from_secs(1))
        .await
        .is_err());
    assert!(rx.try_recv().is_err() && gate.pending.lock().unwrap().is_empty());
    std::fs::remove_dir_all(context.workspace_root).unwrap();
}
