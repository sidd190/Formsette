import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState } from "react";
import { FormFields } from "../FormFields";
import { api } from "../lib/api";
import { TYPES, type Answers, type Cond, type FieldT, type Form, type Section } from "../lib/form";
import { TEMPLATES } from "../lib/templates";
import { Check, Labeled, useAct, useSay } from "../ui";
import type { TabProps } from "./Event";

type SaveState = "saved" | "editing" | "saving" | "failed";
const SAVE_WORD: Record<SaveState, string> = { saved: "Draft saved", editing: "Unsaved changes", saving: "Saving", failed: "Not saved" };
const uid = () => "f" + Math.random().toString(36).slice(2, 9);
const HAS_OPTIONS = ["choice", "multi", "dropdown"];

export default function Builder({ base, org, event, reload }: TabProps) {
  const [form, setForm] = useState<Form>(event.draft);
  const [saved, setSaved] = useState<SaveState>("saved");
  const [open, setOpen] = useState("");
  const [answers, setAnswers] = useState<Answers>({});
  const { run, busy } = useAct();
  const say = useSay();
  const dirty = useRef(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef(form);
  latest.current = form;

  const change = (f: Form) => {
    dirty.current = true;
    setSaved("editing");
    setForm(f);
  };
  // Saves run one after another so an older draft never lands on a newer one.
  const flush = () => {
    if (!dirty.current) return chain.current;
    dirty.current = false;
    setSaved("saving");
    chain.current = chain.current.then(() =>
      api("PUT", base + "/draft", latest.current).then(
        () => setSaved(dirty.current ? "editing" : "saved"),
        (e) => { dirty.current = true; setSaved("failed"); say(e.message); },
      ),
    );
    return chain.current;
  };
  useEffect(() => {
    const t = setTimeout(flush, 700);
    return () => clearTimeout(t);
  }, [form]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => void flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const fields = form.sections.flatMap((s) => s.fields);
  const setSection = (i: number, s: Section) => change({ sections: form.sections.map((x, j) => (j === i ? s : x)) });
  const sectionUp = (i: number) => {
    const next = [...form.sections];
    [next[i - 1], next[i]] = [next[i], next[i - 1]];
    change({ sections: next });
  };
  const moveField = (f: FieldT, to: string) =>
    change({ sections: form.sections.map((s) => ({ ...s, fields: s.id === to ? [...s.fields, f] : s.fields.filter((x) => x.id !== f.id) })) });
  const addSection = () => change({ sections: [...form.sections, { id: uid(), title: "", fields: [] }] });
  const addField = (i: number, type: string) => {
    const f: FieldT = { id: uid(), type, label: "", ...(HAS_OPTIONS.includes(type) ? { options: ["Option 1"] } : {}) };
    setSection(i, { ...form.sections[i], fields: [...form.sections[i].fields, f] });
    setOpen(f.id);
  };
  const dragEnd = (i: number) => (e: DragEndEvent) => {
    const list = form.sections[i].fields;
    const from = list.findIndex((f) => f.id === e.active.id), to = list.findIndex((f) => f.id === e.over?.id);
    if (from >= 0 && to >= 0 && from !== to) setSection(i, { ...form.sections[i], fields: arrayMove(list, from, to) });
  };

  const importFile = (file?: File) =>
    file && run(async () => {
      const out = await api("POST", `/orgs/${org}/import/google-form`, JSON.parse(await file.text()));
      change(out.form);
      say(out.skipped.length ? `Imported. Skipped: ${out.skipped.join(", ")}` : "Imported");
    });

  return (
    <div className="builder">
      <div>
        <div className="bar">
          <span className="save" role="status" data-state={saved}><i aria-hidden="true" />{SAVE_WORD[saved]}</span>
          {saved === "failed" && <button className="btn" onClick={() => void flush()}>Try again</button>}
          <button className="btn go" disabled={busy} onClick={() => run(async () => { await flush(); await api("POST", base + "/publish-form"); reload(); }, "The form is live")}>Publish form</button>
        </div>
        <p className="hint">Name, email, enrollment number and phone are always asked. Add the rest here. Published version: {event.formVersion}. Changes stay private until you publish.</p>
        {fields.length === 0 && (
          <div className="templates">
            <p>Start from:</p>
            {TEMPLATES.map((t) => <button key={t.name} className="btn" onClick={() => change(structuredClone(t.form))}>{t.name}</button>)}
            <label className="btn">Google Forms JSON<input type="file" accept=".json" className="sr" onChange={(e) => importFile(e.target.files?.[0])} /></label>
            <p className="hint">The JSON is what the Google Forms API returns for <code>forms.get</code>.</p>
          </div>
        )}
        {form.sections.map((s, i) => (
          <section key={s.id} className="edit-section">
            {form.sections.length > 1 && (
              <div className="inline">
                <Labeled label="Section title">{(id) => <input id={id} value={s.title} onChange={(e) => setSection(i, { ...s, title: e.target.value })} />}</Labeled>
                <button className="btn plain" disabled={i === 0} onClick={() => sectionUp(i)}>Move section up</button>
                <button className="btn plain" onClick={() => confirm("Delete this section and its questions?") && change({ sections: form.sections.filter((x) => x.id !== s.id) })}>Delete section</button>
              </div>
            )}
            {(i > 0 || s.showIf) && <Condition cond={s.showIf} before={form.sections.slice(0, i).flatMap((x) => x.fields)} onChange={(showIf) => setSection(i, { ...s, showIf })} what="section" />}
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dragEnd(i)}>
              <SortableContext items={s.fields.map((f) => f.id)} strategy={verticalListSortingStrategy}>
                <ul className="questions">
                  {s.fields.map((f) => (
                    <Row key={f.id} f={f} open={open === f.id} before={fields.slice(0, fields.findIndex((x) => x.id === f.id))}
                      onToggle={() => setOpen(open === f.id ? "" : f.id)}
                      onChange={(nf) => setSection(i, { ...s, fields: s.fields.map((x) => (x.id === f.id ? nf : x)) })}
                      onDelete={() => setSection(i, { ...s, fields: s.fields.filter((x) => x.id !== f.id) })}
                      sections={form.sections} at={s.id} onMove={(to) => moveField(f, to)} />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
            <label className="add">Add a question
              <select value="" onChange={(e) => addField(i, e.target.value)}>
                <option value="" disabled>Choose a type</option>
                {TYPES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
              </select>
            </label>
          </section>
        ))}
        {form.sections.length === 0 ? <button className="btn" onClick={addSection}>Add the first section</button> : <button className="btn plain" onClick={addSection}>Add a section</button>}
      </div>
      <aside className="preview" aria-label="Preview">
        <h2>What people see</h2>
        <FormFields form={form} answers={answers} onAnswer={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))} />
        {fields.length === 0 && <p className="hint">Questions appear here as you add them.</p>}
      </aside>
    </div>
  );
}

function Row({ f, open, before, onToggle, onChange, onDelete, sections, at, onMove }: { f: FieldT; open: boolean; before: FieldT[]; onToggle: () => void; onChange: (f: FieldT) => void; onDelete: () => void; sections: Section[]; at: string; onMove: (to: string) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: f.id });
  const num = (v: string) => (v === "" ? undefined : Number(v));
  const bounds = { short: "length", long: "length", number: "value", scale: "step", multi: "choices" }[f.type];
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className="question" data-drag={isDragging} data-open={open}>
      <div className="qhead">
        <button ref={setActivatorNodeRef} className="grip" {...attributes} {...listeners} aria-label={`Move ${f.label || "question"}. Press space, then arrow keys.`}>
          <svg width="14" height="20" viewBox="0 0 14 20" aria-hidden="true">{[3, 10, 17].flatMap((y) => [4, 10].map((x) => <circle key={x + "-" + y} cx={x} cy={y} r="1.8" fill="currentColor" />))}</svg>
        </button>
        <button className="qname" onClick={onToggle} aria-expanded={open}>
          <b>{f.label || "Untitled question"}</b>
          <span>{TYPES.find((t) => t[0] === f.type)?.[1]}{f.required ? ", required" : ""}{f.showIf ? ", conditional" : ""}</span>
        </button>
      </div>
      {open && (
        <div className="qbody">
          <Labeled label="Question">{(id) => <input id={id} autoFocus value={f.label} onChange={(e) => onChange({ ...f, label: e.target.value })} />}</Labeled>
          <Labeled label="Help text">{(id) => <input id={id} value={f.help || ""} onChange={(e) => onChange({ ...f, help: e.target.value })} />}</Labeled>
          {HAS_OPTIONS.includes(f.type) && (
            <Labeled label="Options" hint="One per line.">{(id) => <textarea id={id} rows={4} value={(f.options || []).join("\n")} onChange={(e) => onChange({ ...f, options: e.target.value.split("\n") })} onBlur={() => onChange({ ...f, options: (f.options || []).map((o) => o.trim()).filter(Boolean) })} />}</Labeled>
          )}
          {bounds && (
            <div className="inline">
              <Labeled label={`Lowest ${bounds}`}>{(id) => <input id={id} type="number" value={f.min ?? ""} onChange={(e) => onChange({ ...f, min: num(e.target.value) })} />}</Labeled>
              <Labeled label={`Highest ${bounds}`}>{(id) => <input id={id} type="number" value={f.max ?? ""} onChange={(e) => onChange({ ...f, max: num(e.target.value) })} />}</Labeled>
            </div>
          )}
          {f.type === "short" && <Labeled label="Format (regular expression)" hint="Example for an enrollment number: [0-9]{11}">{(id) => <input id={id} value={f.pattern || ""} onChange={(e) => onChange({ ...f, pattern: e.target.value || undefined })} />}</Labeled>}
          <Check label="Required" checked={!!f.required} onChange={(required) => onChange({ ...f, required })} />
          <Check label="Hide from blind reviewers" checked={!!f.identifying} onChange={(identifying) => onChange({ ...f, identifying })} hint="For answers that reveal who someone is. Files are always hidden." />
          <Condition cond={f.showIf} before={before} onChange={(showIf) => onChange({ ...f, showIf })} what="question" />
          {sections.length > 1 && (
            <Labeled label="In section">{(id) => <select id={id} value={at} onChange={(e) => onMove(e.target.value)}>{sections.map((s, n) => <option key={s.id} value={s.id}>{s.title || `Section ${n + 1}`}</option>)}</select>}</Labeled>
          )}
          <button className="btn plain danger" onClick={onDelete}>Delete question</button>
        </div>
      )}
    </li>
  );
}

function Condition({ cond, before, onChange, what }: { cond?: Cond; before: FieldT[]; onChange: (c?: Cond) => void; what: string }) {
  if (before.length === 0 && !cond) return null; // a moved question keeps a way to clear its condition
  const target = before.find((f) => f.id === cond?.field);
  return (
    <div className="inline cond">
      <Labeled label={`Show this ${what}`}>{(id) => (
        <select id={id} value={cond?.field || ""} onChange={(e) => onChange(e.target.value ? { field: e.target.value, op: "eq", value: "" } : undefined)}>
          <option value="">Always</option>
          {before.map((f) => <option key={f.id} value={f.id}>Depends on: {f.label || "untitled"}</option>)}
        </select>
      )}</Labeled>
      {cond && (
        <Labeled label="When the answer">{(id) => (
          <select id={id} value={cond.op} onChange={(e) => onChange({ ...cond, op: e.target.value as Cond["op"] })}>
            <option value="eq">is</option><option value="neq">is not</option><option value="has">includes</option><option value="filled">is filled in</option>
          </select>
        )}</Labeled>
      )}
      {cond && cond.op !== "filled" && (
        <Labeled label="Value">{(id) => target?.options ? (
          <select id={id} value={cond.value} onChange={(e) => onChange({ ...cond, value: e.target.value })}>
            <option value="">Choose</option>{target.options.map((o) => <option key={o}>{o}</option>)}
          </select>
        ) : <input id={id} value={cond.value || ""} onChange={(e) => onChange({ ...cond, value: e.target.value })} />}</Labeled>
      )}
    </div>
  );
}
