import { visible, type Answers, type FieldT, type Form } from "./lib/form";
import { Labeled } from "./ui";

type Props = {
  form: Form;
  answers: Answers;
  errors?: Record<string, string>;
  files?: Record<string, File>;
  onAnswer: (id: string, v: any) => void;
  onFile?: (id: string, f: File | undefined) => void;
  existing?: Record<string, string>;
};

/** The one renderer for a form: the public page, editing and the builder preview all use it. */
export function FormFields({ form, answers, errors = {}, files = {}, onAnswer, onFile, existing = {} }: Props) {
  return (
    <>
      {visible(form, answers).map((s) => (
        <section key={s.id} className="form-section">
          {s.title && <h2>{s.title}</h2>}
          {s.description && <p className="lede">{s.description}</p>}
          {s.fields.map((f) => (
            <Question key={f.id} f={f} value={answers[f.id]} error={errors[f.id]} onChange={(v) => onAnswer(f.id, v)}
              file={files[f.id]} existing={existing[f.id]} onFile={(file) => onFile?.(f.id, file)} />
          ))}
        </section>
      ))}
    </>
  );
}

function Question({ f, value, error, onChange, file, onFile, existing }: { f: FieldT; value: any; error?: string; onChange: (v: any) => void; file?: File; onFile: (f?: File) => void; existing?: string }) {
  const label = <>{f.label || <em>Untitled question</em>}{f.required && <span className="req"> (required)</span>}</>;
  if (f.type === "choice" || f.type === "multi" || f.type === "scale") {
    const lo = f.min ?? 1, hi = Math.min(f.max ?? 5, lo + 20);
    const options = f.type === "scale" ? Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i)) : f.options || [];
    const multi = f.type === "multi";
    const picked: string[] = multi ? value || [] : [String(value ?? "")];
    return (
      <fieldset className="field" data-bad={!!error}>
        <legend>{label}</legend>
        {f.help && <p className="hint">{f.help}</p>}
        <div className={f.type === "scale" ? "picks scale" : "picks"}>
          {options.map((o) => (
            <label key={o} className="pick">
              <input type={multi ? "checkbox" : "radio"} name={f.id} checked={picked.includes(o)}
                onChange={(e) => onChange(multi ? (e.target.checked ? [...picked, o] : picked.filter((x) => x !== o)) : o)} />
              <span>{o}</span>
            </label>
          ))}
        </div>
        {error && <p className="err" role="alert">{error}</p>}
      </fieldset>
    );
  }
  if (f.type === "consent") {
    return (
      <div className="field" data-bad={!!error}>
        <label className="check">
          <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
          <span>{label}{f.help && <small>{f.help}</small>}</span>
        </label>
        {error && <p className="err" role="alert">{error}</p>}
      </div>
    );
  }
  return (
    <Labeled label={label} error={error} hint={f.type === "file" ? [f.help, "PDF or image, up to 5 MB.", existing && !file ? `Current file: ${existing}` : ""].filter(Boolean).join(" ") : f.help}>
      {(id, d) => {
        const common = { id, "aria-describedby": d, "aria-invalid": !!error, required: false };
        if (f.type === "long") return <textarea {...common} rows={4} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
        if (f.type === "dropdown")
          return (
            <select {...common} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
              <option value="">Choose</option>
              {f.options?.map((o) => <option key={o}>{o}</option>)}
            </select>
          );
        if (f.type === "file") return <input {...common} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.zip,.docx" onChange={(e) => onFile(e.target.files?.[0])} />;
        const type = ({ number: "number", date: "date", time: "time", url: "url" } as Record<string, string>)[f.type] || "text";
        return <input {...common} type={type} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
      }}
    </Labeled>
  );
}
