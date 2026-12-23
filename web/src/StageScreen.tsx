// What the product itself shows at each step. Real components, filled with a made-up event and "You".
import { FormFields } from "./FormFields";
import { TEMPLATES } from "./lib/templates";
import { PersonMark } from "./PersonMark";
import { Tag } from "./ui";
import { VerdictFace } from "./Verdict";

const form = { sections: [{ ...TEMPLATES[0].form.sections[0], title: "" }] };
const rows = [["p57", "You", "shortlisted"], ["p3", "Applicant 2", "submitted"], ["p8", "Applicant 3", "shortlisted"]];

export function StageScreen({ stage }: { stage: number }) {
  return (
    // A picture of the product, not controls to use.
    <div className={"screen screen-" + stage} inert>
      {stage === 0 && <FormFields form={form} answers={{ year: "2nd", teams: ["Tech"] }} onAnswer={() => {}} />}
      {stage === 1 && <table><tbody>{rows.map(([id, name, state]) => <tr key={id}><td><PersonMark id={id} /> {name}</td><td><Tag state={state} /></td></tr>)}</tbody></table>}
      {stage === 5 && <div className="verdict in"><VerdictFace kind="in" title="Come in" detail="You" /></div>}
      {stage === 7 && (
        <table className="paper"><thead><tr><th>S. No.</th><th>Name</th><th>Present</th><th>Signature</th></tr></thead>
          <tbody>{["You", "Applicant 2", "Applicant 3", "Applicant 4"].map((n, i) => <tr key={n}><td>{i + 1}</td><td>{n}</td><td>P</td><td /></tr>)}</tbody></table>
      )}
    </div>
  );
}
