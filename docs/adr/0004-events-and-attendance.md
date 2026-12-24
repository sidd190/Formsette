# ADR 4: Registration, tickets and attendance

Status: accepted. Answers the event and attendance questions.

- Are registration and attendance separate? Yes, two tables. One attendance row per event and person.
- Can someone attend without registering? Only as a walk-in if the event allows it. The walk-in creates a registration marked as such.
- Can someone register another person? They can type another address; the link and ticket go to that address, so control stays with its owner.
- Are registrations editable? Yes until the form deadline, through the signed link. Every state change is kept in history. Answers keep the form version they were given under.
- Can organizers correct answers? Yes, organizers and above: name, enrollment number, phone and answers, with a reason, kept in the history and audit log. Not the email, because the person's link is tied to it, and not uploaded files.
- Can a decision be dodged? A rejected person cannot cancel and register again, and a walk-in matching their email or enrollment number is refused until an organizer changes their state. A new registration under another email with the enrollment or phone number of a rejected person is held for an organizer instead of getting a place, also from the waitlist or by editing. The person is not told why, or anyone could learn a classmate's result by typing their number. Someone who gives a different number, or none, is a new registrant: identity is not verified. Erasing their data also removes the decision.
- How do people find events? By link or QR poster, or the club's public page at `/c/<club>`, which lists published upcoming events.
- Can organizers override attendance? Yes, organizers and above, with a required reason, written to the audit log.
- Attendee QR or venue QR? Attendee QR. A venue QR lets anyone who photographs the poster mark themselves present.
- Should check-in require internet? No. The scanner keeps a roster and an outbox and merges later.
- Duplicate scans? Every operation carries a client id, so retries are ignored. The earliest check-in wins; later ones report "already in".
- What counts as proof? A ticket scan by a signed-in volunteer, or a volunteer's manual mark, with who, when and which gate. It proves a ticket was shown, not who held it.
- Can attendance be corrected, by whom, with a reason? Yes, organizers and above, reason required. A volunteer can undo their own gate's mistake, reason required.
- What counts for club hours? Per event: the check-in window, whether check-out is required, minimum minutes, and hours credited.

## Tickets and their limits
The QR holds the registration id, a time step and an HMAC under a per-registration secret.

- Rotating mode: the code changes every 30 seconds and is accepted for about 90. A forwarded screenshot goes stale.
- The attendee can also show a fixed code (printed, or a saved picture). It is accepted but the scanner says "check ID" with the name and enrollment number, and records nothing until the volunteer confirms.
- Static mode: the fixed code is accepted without the ID prompt.

Not prevented: a friend streaming their live screen, a volunteer who marks someone by hand, or a volunteer extracting secrets from the offline roster to forge codes (they could mark that person by hand anyway). Offline scanners trust their own clock; a phone with a clock more than a minute wrong will ask for ID.
