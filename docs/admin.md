# Admin panel

Runs a server with other people on it. It is off until you name the addresses that may open it. Everyone you name has full control.

| Tab      | What it does                                                                                                                                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Overview | Charts for the last 7, 30 or 90 days beside the days before: scans by outcome, growth, busy hours, common problems, most scanned websites, most active users and calls by coding tools. Below them, how close the server is to its limits. |
| Users    | Everyone with an account. The last login stays after the sessions end. **Manage** shows what a user did, warns or bans them, keeps a private note, ends their sessions, or deletes them with all they saved.                               |
| Designs  | Every scan and mashup with its user, status, problem and tool calls. **Manage** opens a shared design, stops its link, a running scan or its repeats, blocks the website, or deletes the design.                                           |
| Site     | Pauses sign-ups or scans, shows an announcement to every user, and lists the websites that nobody may scan, and ends open admin sessions.                                                                                                  |
| Activity | The last 500 things done in the panel, with every login, ban and deletion, and which admin did them.                                                                                                                                       |

Most of a chart is a link. A day, an outcome, a website or a problem opens the scans behind it.

The charts read what the server already stores and add no tracking. So each design counts once, on the day of its latest scan, and deleted designs and users are gone from them. Calls by coding tools are kept for 30 days and counted by UTC day. Everything else uses your time zone.

## Moderate

- **Warn** shows your message on the user's dashboard until they confirm it. You see whether they did, and can withdraw it. Nothing is emailed.
- **Ban** logs the user out, stops their scans and hides everything they shared, for a day, a week, 30 days or until you lift it. They see the reason when they try to log in. Lifting the ban, or its end, brings their designs and links back.
- **Delete** needs the user's address as a confirmation and cannot be undone. A deleted user can sign up again, so ban whoever should stay out.
- **A reported share link** finds its design when you paste it into the search of the Designs tab. After **Stop sharing** the user can share the design again with a new link. Delete the design to prevent that.
- **A blocked website** covers its subdomains. It is compared with the address that is entered, so a different address that redirects there still works. Finished designs stay until you delete them.

Designs that are not shared show the website's name only, not the page or anything that was found. The API also logs every login and action with the user's id.

## Set it up

1. Set up [Google and GitHub login](social-login.md). With [email](email.md) on, the panel can also send you a login link.
2. Add the address to `.env` and restart the API. Separate several with commas. Each must be the verified main address of a Google or GitHub account.

```sh
STYLENOME_ADMIN_EMAIL=
```

On your computer, open `http://127.0.0.1:3000/admin`. On a server with a [public domain](deployment/caddy.md), the panel is at `admin.` in front of that domain and nowhere else:

3. Point the DNS record `admin` at the server, like the domain itself.
4. Add the last block of [the Caddy example](../infrastructure/caddy/sites/stylenome.caddy.example) to your `stylenome.caddy` and reload Caddy.

A private server without a domain has no panel.

## What protects it

- The API checks the token from Clerk, and that it was issued to the panel's own address. Then it asks Clerk for the verified main email address and compares it with the ones you named.
- A login link goes only to an address you named, works once and expires after an hour. At most three are sent to it an hour, and the page never says whether an address was right.
- Notes stay in the panel. No answer to a user contains them.
- A login lasts eight hours and ends when the API restarts. Any admin can end the others under **Site**. Ending all of them also cancels login links that were not used yet. To remove an admin, delete the address from `.env` and restart the API. It is separate from user accounts, so a password or a login link for the same address on the public site does not open the panel.
- Requests from any other origin are refused, including the public site.
- Nginx serves only this page, its files and its API routes on the panel's host, and refuses them on every other host. No site can show it in a frame.

Whoever controls one of those Google or GitHub accounts or inboxes, or your Clerk or Resend account can open the panel. Turn on two-factor login for all of them.
