import type { Form } from "./form";

export const TEMPLATES: { name: string; form: Form }[] = [
  { name: "Club recruitment", form: { sections: [
    { id: "s1", title: "About you", fields: [
      { id: "year", type: "choice", label: "Which year are you in?", required: true, options: ["1st", "2nd", "3rd", "4th"] },
      { id: "teams", type: "multi", label: "Which teams interest you?", required: true, max: 2, options: ["Tech", "Design", "Content", "Operations"] },
    ] },
    { id: "s2", title: "Your work", fields: [
      { id: "why", type: "long", label: "Why this club?", required: true, max: 800 },
      { id: "repo", type: "url", label: "Something you made", help: "A repository, a portfolio, a video.", showIf: { field: "teams", op: "has", value: "Tech" } },
      { id: "cv", type: "file", label: "Resume", identifying: true },
    ] },
  ] } },
  { name: "Workshop", form: { sections: [{ id: "s1", title: "", fields: [
    { id: "exp", type: "choice", label: "Have you done this before?", required: true, options: ["Never", "A little", "Often"] },
    { id: "laptop", type: "choice", label: "Will you bring a laptop?", required: true, options: ["Yes", "No"] },
    { id: "want", type: "short", label: "One thing you want to leave knowing" },
  ] }] } },
  { name: "Fest night", form: { sections: [{ id: "s1", title: "", fields: [
    { id: "college", type: "short", label: "College", required: true },
    { id: "perform", type: "choice", label: "Performing?", options: ["Yes", "No"], required: true },
    { id: "act", type: "short", label: "What is the act, and how long?", required: true, showIf: { field: "perform", op: "eq", value: "Yes" } },
    { id: "rules", type: "consent", label: "I will carry my college ID to the gate.", required: true },
  ] }] } },
];
