# ADR 2: The organization is the tenant

Status: accepted. Answers the tenancy and self-hosting questions.

- Is an institution the tenant or an organization? The organization (club, cell, department). There is no institution object.
- Can someone belong to multiple organizations? Yes, with one role in each.
- Can an event have multiple organizing organizations? No. One org owns the event. Co-hosts are added as members, optionally limited to that event.
- Can institution administrators inspect organization data? Not through the app. The instance admin can create organizations and accounts but has no role in them unless invited. Whoever runs the server can still read the database file; this is stated, not hidden.
- One institution per deployment? Not required. One deployment hosts many organizations.
- What works without proprietary services? Everything. SMTP is any server. OIDC is optional. WhatsApp is a click-to-send link.

## Roles
| Power | owner | admin | organizer | reviewer | volunteer |
|---|---|---|---|---|---|
| See org and its events | y | y | y | y | y |
| Create and edit events and forms | y | y | y | | |
| Read responses | y | y | y | y | |
| Score, recommend, shortlist | y | y | y | y | |
| Accept, reject, delete, message | y | y | y | | |
| Check in, walk-ins, undo | y | y | y | | y |
| Correct answers | y | y | y | | |
| Attendance corrections, export | y | y | y | | |
| Members, webhooks, audit, defaults | y | y | | | |
| Grant owner or admin | y | | | | |

Reviewers and volunteers can be limited to named events.

Every organization route is declared in one table with the power it needs. Middleware resolves membership and checks that the event in the URL belongs to the organization in the URL. A test walks that table from a second organization, so a new route is covered without writing a new test.
