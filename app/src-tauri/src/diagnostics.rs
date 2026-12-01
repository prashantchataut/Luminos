//! Smart Crash Doctor commands: analyse this launch's output and the newest crash report on disk, then run the
//! one-click self-healing action through `luminos_core::repair`.
//!
//! The analysis is offline and heuristic by design: it explains a failure in plain language and offers only fixes
//! the engine can actually carry out. A finding with no fix gets no button, never a button that does nothing.
use crate::{blocking, err, R};
use luminos_core::{
    crash::{self, Finding, Fix},
    instances, repair,
};
use serde_json::{json, Value};

fn finding_json(f: &Finding, index: usize) -> Value {
    let action = f.fix.action();
    json!({
        "index": index,
        "title": f.title,
        "detail": f.detail,
        "kind": f.fix.kind(),
        "target": f.fix.target(),
        // `null` when Luminos has no automatic repair: the card then only offers the report.
        "action": action.map(|a| json!({ "label": a.label, "detail": a.detail, "kind": a.fix.kind() })),
    })
}

/// Analyse the log the window already holds plus the newest `crash-reports/*.txt` of the instance.
#[tauri::command(rename_all = "camelCase")]
pub async fn crash_doctor(instance_id: Option<String>, log: Vec<String>) -> R<Value> {
    blocking(move || {
        let joined = log.join("\n");
        let mut findings = crash::analyse(&joined);
        let mut report: Option<String> = None;
        let inst = instance_id
            .as_deref()
            .and_then(|id| instances::list().into_iter().find(|i| i.id == id));
        if let Some(inst) = &inst {
            // The report on disk often says more than the tail the window kept.
            if let Some(path) = crash::latest_report(inst) {
                if let Ok(text) = std::fs::read_to_string(&path) {
                    report = Some(path.display().to_string());
                    for f in crash::analyse(&text) {
                        if !findings.iter().any(|x| x.title == f.title) {
                            findings.push(f);
                        }
                    }
                }
            }
        }
        let findings_json: Vec<Value> = findings.iter().enumerate().map(|(i, f)| finding_json(f, i)).collect();
        let can_repair = findings.iter().any(|f| f.fix.action().is_some());
        Ok(json!({
            "findings": findings_json,
            "report": report,
            "instance": inst.as_ref().map(|i| i.name.clone()),
            "diagnostic": match &inst {
                Some(i) => repair::diagnostic_report(i, &findings, &log),
                None => joined,
            },
            "canRepair": can_repair,
        }))
    })
    .await
}

/// Run one Crash Doctor action. `fix` is the finding's `kind`; `target` names the mod for `isolate-mod`.
#[tauri::command(rename_all = "camelCase")]
pub async fn crash_doctor_apply(instance_id: String, fix: String, target: Option<String>, memory_mb: Option<u32>) -> R<Value> {
    blocking(move || {
        let inst = instances::list()
            .into_iter()
            .find(|i| i.id == instance_id)
            .ok_or_else(|| "That instance no longer exists".to_string())?;
        let which = match fix.as_str() {
            "more-memory" => Fix::MoreMemory,
            "switch-java" => Fix::SwitchJava,
            "reverify" => Fix::ReverifyLibraries,
            "isolate-mod" => Fix::IsolateMod(target.unwrap_or_else(|| "unknown".into())),
            "install-mod" => Fix::InstallDependency(target.ok_or_else(|| "Which mod should be installed?".to_string())?),
            other => return Err(format!("Luminos has no repair called “{other}”.")),
        };
        let finding = Finding { title: String::new(), detail: String::new(), fix: which };
        let (outcome, new_ram) = repair::apply(&finding, &inst, memory_mb.unwrap_or(4096)).map_err(err)?;
        Ok(json!({
            "outcome": { "fix": outcome.fix, "summary": outcome.summary, "changed": outcome.changed, "retry": outcome.retry },
            "memoryMb": new_ram,
        }))
    })
    .await
}
