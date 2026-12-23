/** Canvas drawings take their colours from theme.css, so there is one palette. */
export const ink = (name: string) => getComputedStyle(document.documentElement).getPropertyValue("--" + name).trim();
