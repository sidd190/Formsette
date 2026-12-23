// What the product itself shows at each step. Real components, filled with a made-up event and "You".
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { FormFields } from "./FormFields";
import { COUNT, coming } from "./lib/journey";
import { TEMPLATES } from "./lib/templates";
import { fill, STARTERS } from "./lib/messages";
import { PersonMark } from "./PersonMark";
import { Tag } from "./ui";
import { VerdictFace } from "./Verdict";
import { Wristband } from "./Wristband";

const form = { sections: [{ ...TEMPLATES[0].form.sections[0], title: "" }] };
const sample = { name: "there", event: "Line Follower Night", date: "Friday, 6 pm", venue: "the auditorium", link: "your ticket link" };
const rows = [["p57", "You", "shortlisted"], ["p3", "Applicant 2", "submitted"], ["p8", "Applicant 3", "shortlisted"]];
const confirmed = Array.from({ length: COUNT }, (_, i) => i).filter(coming).length;

function Ticket() {
  const [img, setImg] = useState("");
  useEffect(() => { QRCode.toDataURL("Formsette sample ticket", { margin: 2, width: 280 }).then(setImg); }, []);
  return <Wristband img={img} name="You" sub="Line Follower Night"><span className="timer"><i style={{ transform: "scaleX(.6)" }} />new code in 18s</span></Wristband>;
}

export function StageScreen({ stage }: { stage: number }) {
  return (
    // A picture of the product, not controls to use.
    <div className={"screen screen-" + stage} inert>
      {stage === 0 && <FormFields form={form} answers={{ year: "2nd", teams: ["Tech"] }} onAnswer={() => {}} />}
      {stage === 1 && <table><tbody>{rows.map(([id, name, state]) => <tr key={id}><td><PersonMark id={id} /> {name}</td><td><Tag state={state} /></td></tr>)}</tbody></table>}
      {stage === 2 && <article className="mail"><b>{fill(STARTERS[0].subject, sample)}</b><p>{fill(STARTERS[0].body, sample)}</p></article>}
      {stage === 3 && <div className="rsvp"><h2>Are you coming?</h2><button className="btn" aria-pressed="true">Yes, I am coming</button> <button className="btn">I cannot come</button></div>}
      {stage === 4 && <Ticket />}
      {stage === 5 && <div className="verdict in"><VerdictFace kind="in" title="Come in" detail="You" /></div>}
      {stage === 6 && <div className="door"><p className="count"><b>{confirmed - 12}</b> inside <span>of {confirmed} confirmed</span></p></div>}
      {stage === 7 && (
        <table className="paper"><thead><tr><th>S. No.</th><th>Name</th><th>Present</th><th>Signature</th></tr></thead>
          <tbody>{["You", "Applicant 2", "Applicant 3", "Applicant 4"].map((n, i) => <tr key={n}><td>{i + 1}</td><td>{n}</td><td>P</td><td /></tr>)}</tbody></table>
      )}
    </div>
  );
}
