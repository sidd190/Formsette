# ADR 6: Interface

Status: accepted.

- Idea: every response is a person seen from above. The landing page follows one of them from form to sheet; the Door tab draws the same figures from real data.
- Colours from an event night: asphalt, tube light, flex banner yellow and red, marker blue, wristband green. Type: Teko, Mukta and Kalam, self-hosted.
- Canvas 2D, not three.js: a top view of a few hundred figures needs no 3D, and it runs on cheap phones.
- GSAP ScrollTrigger and Lenis only on the landing page, not loaded when the visitor asks for reduced motion.
- The scanner judges tickets on the phone, so it needs HTTPS (WebCrypto and camera).
- Not used: bencho.dev components (nothing there was needed), a component library, anime.js.
