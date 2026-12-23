export const STARTERS = [
  { name: "You are selected", subject: "You are in: {{event}}", body: "Hi {{name}},\n\nYou have a place at {{event}} on {{date}}, {{venue}}.\n\nYour ticket, and a button to say whether you are coming:\n{{link}}" },
  { name: "Reminder", subject: "Tomorrow: {{event}}", body: "Hi {{name}},\n\n{{event}} is on {{date}} at {{venue}}. Carry your college ID. Your ticket:\n{{link}}" },
  { name: "Not this time", subject: "About {{event}}", body: "Hi {{name}},\n\nWe could not offer you a place at {{event}} this time. Thank you for applying." },
];

/** Display-only twin of the server's merge; the server does the real one. */
export const fill = (text: string, v: Record<string, string>) => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => v[k] ?? m);
