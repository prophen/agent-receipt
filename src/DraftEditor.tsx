import { useId } from "react";
import { draftLimit } from "../lib/draft";

export function DraftEditor({ original, value, onChange, disabled }: {
  original: string; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="draft-editor">
      <div>
        <label htmlFor={id}>Draft reply</label>
        {value !== original && <button type="button" className="quiet" disabled={disabled}
          onClick={() => onChange(original)}>Restore original</button>}
      </div>
      <textarea id={id} dir="auto" rows={4} maxLength={draftLimit} value={value}
        aria-describedby={id + "-hint"} disabled={disabled} onChange={event => onChange(event.target.value)} />
      <small id={id + "-hint"} aria-live="polite">
        {!value.trim() ? "Enter a reply to sign." : value.length >= draftLimit - 100
          ? `${draftLimit - value.length} characters left`
          : value === original ? "Edit before signing." : "Edited · signing uses this version."}
      </small>
    </div>
  );
}
