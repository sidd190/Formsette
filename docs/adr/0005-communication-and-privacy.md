# ADR 5: Messages and data

Status: accepted. Answers the communication and privacy questions.

- SMTP initially? Yes, any SMTP server.
- WhatsApp API later? Not planned in v1. Click-to-send `wa.me` links open the organizer's own WhatsApp.
- What if delivery fails? The outbox retries with backoff, keeps the last error per recipient, and allows manual retry. Registration never waits for mail. Delivery is at-least-once: a crash between SMTP accepting a message and the row being updated sends it twice.
- Who pays for messaging on self-hosted deployments? Whoever runs it, through their own SMTP account.
- Who owns submitted data? The organization that runs the event holds it; the person can export and delete their own.
- Can users delete submissions? Yes, from their signed link. Name, contact, answers and files are erased.
- Can organizations override deletion? No. What remains is an anonymous row so counts stay correct.
- What must be retained for club hours? Unknown: the official IPU format and its retention rule are not available. The organizer should export the sheet before the retention period ends. Retention is per event, off by default, and erases personal fields that many days after the event.
