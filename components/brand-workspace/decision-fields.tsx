"use client";
import { useId, useState } from "react";
import { ActionForm, type BrandCopy } from "./action-form";

export type DecisionChoice = "" | "approved" | "changes_requested";

/** A change request must say what to change; approval requires an explicit selection first so one click never approves usage rights by accident. */
export function DecisionFields({
  b,
  initial = "",
  value,
  onChange,
}: {
  b: BrandCopy;
  initial?: DecisionChoice;
  value?: DecisionChoice;
  onChange?: (next: DecisionChoice) => void;
}) {
  const [internal, setInternal] = useState<DecisionChoice>(initial);
  const decision = value !== undefined ? value : internal;
  const setDecision = (next: DecisionChoice) => {
    if (onChange) onChange(next);
    if (value === undefined) setInternal(next);
  };
  const hint = useId();
  const labelId = useId();
  const changes = decision === "changes_requested";
  const approved = decision === "approved";

  return (
    <div className="ys-decision-box" data-decision-mode={decision}>
      <span id={labelId} className="bw-muted">
        {b.decision}
      </span>
      <div className="ys-decision-tabs" role="radiogroup" aria-labelledby={labelId}>
        <button
          type="button"
          role="radio"
          className="ys-decision-tab"
          aria-checked={approved}
          data-decision-choice="approved"
          onClick={() => setDecision("approved")}
        >
          {b.approve}
        </button>
        <button
          type="button"
          role="radio"
          className="ys-decision-tab"
          aria-checked={changes}
          data-decision-choice="changes_requested"
          onClick={() => setDecision("changes_requested")}
        >
          {b.requestChanges}
        </button>
      </div>
      <input type="hidden" name="decision" value={decision} />
      <label>
        {changes ? `${b.decisionForm.changesReason} (${b.required})` : `${b.decisionComment} (${b.optional})`}
        <textarea name="comment" maxLength={2000} required={changes} aria-describedby={hint} />
        <span id={hint} className="bw-muted">
          {changes
            ? b.decisionForm.changesReasonHint
            : approved
              ? b.decisionForm.commentOptional
              : b.decisionForm.selectFirst}
        </span>
      </label>
      {/* Only an explicit approval asks for usage-rights confirmation; unselected starts neutral. */}
      {approved && (
        <label className="bw-check">
          <input type="checkbox" required name="confirmed" />
          {b.approveConfirm}
        </label>
      )}
    </div>
  );
}

export function ContentDecisionForm({
  projectId,
  contentVersionId,
  expectedRevision,
  b,
}: {
  projectId: string;
  contentVersionId: string;
  expectedRevision: number;
  b: BrandCopy;
}) {
  const [decision, setDecision] = useState<DecisionChoice>("");
  const submitLabel =
    decision === "approved"
      ? b.decisionForm.submitApproval
      : decision === "changes_requested"
        ? b.decisionForm.submitChanges
        : b.decisionForm.submitIdle;

  return (
    <ActionForm
      operation="content.decide"
      fixed={{
        projectId,
        contentVersionId,
        expectedRevision,
      }}
      b={b}
      submitDisabled={decision === ""}
      tone={decision === "approved" ? "primary" : "secondary"}
      submit={submitLabel}
    >
      <DecisionFields b={b} value={decision} onChange={setDecision} />
    </ActionForm>
  );
}
