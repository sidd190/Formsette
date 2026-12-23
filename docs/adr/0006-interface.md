# ADR 6: Interface

Status: accepted.

- Idea: every response is a person seen from above. The landing page follows one of them from form to sheet; the Door tab draws the same figures from real data.
- Colours from an event night: asphalt, tube light, flex banner yellow and red, marker blue, wristband green. Type: Khand, Mukta and Kalam, self-hosted.
- Canvas 2D, not three.js: a top view of a few hundred figures needs no 3D, and it runs on cheap phones.
- GSAP ScrollTrigger and Lenis only on the landing page, not loaded when the visitor asks for reduced motion.
- The scanner judges tickets on the phone, so it needs HTTPS (WebCrypto and camera).
- Organizer side: the same person marks sit in the responses table and in state lanes above it, so moving someone moves their figure. The landing steps show the real product components (form, table, mail, ticket, verdict, sheet).
- Not used: component libraries, anime.js. bencho.dev was looked at, but its licence page served no readable terms (2026-12-23), so no code was copied.
