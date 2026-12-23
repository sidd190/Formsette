# ADR 6: Interface

Status: accepted.

- Idea: the home page draws the whole event in one line: sign-ups run in, become a ticket (a real QR code that changes), and people walk to seats. Every person is still seen from above, in the same marks the responses table and the Door tab use.
- One loud colour, mint, with ink. Every colour is a variable in `web/src/theme.css`; canvas drawings read the same variables. Blue is "you" and the next action; red and green are only verdicts. Type: Tiro Devanagari Hindi and Mukta, which set Hindi and Latin names alike, and Martian Mono for labels. Self-hosted.
- Canvas 2D, not three.js: a top view of a few hundred figures needs no 3D, and it runs on cheap phones.
- No animation library. The first version pinned a crowd to the scroll; it hid the product behind the effect and was removed. Reduced motion gets one still frame.
- The scanner judges tickets on the phone, so it needs HTTPS (WebCrypto and camera).
- Organizer side: the same person marks sit in the responses table and in state lanes above it, so moving someone moves their figure. The landing steps show the real product components (form, table, mail, ticket, verdict, sheet).
- Not used: component libraries, anime.js. bencho.dev was looked at, but its licence page served no readable terms (2026-12-23), so no code was copied.
