# Email

Email is optional. With a [Resend](https://resend.com) API key, people log in with a one-time link and need no password. Without a key Stylenome sends nothing, asks for a password instead, and cannot reset a forgotten one.

| Template                     | Sender     | Subject                                | Sent when                                                                                                 |
| ---------------------------- | ---------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `stylenome-login`            | `auth@`    | Log in to Stylenome                    | Someone logs in by email, signs up with an address that already has an account, or confirms deleting one. |
| `stylenome-admin-login`      | `auth@`    | Log in to the Stylenome admin panel    | The owner asks for a link to the [admin panel](admin.md). Only needed with the panel on.                  |
| `stylenome-sign-up`          | `auth@`    | Finish creating your Stylenome account | Someone signs up. The account is created once the link or the code is used.                               |
| `stylenome-register`         | `auth@`    | Create a Stylenome account             | Someone requests a login email for an address without an account while registration is open.              |
| `stylenome-password-reset`   | `auth@`    | Reset your Stylenome password          | Someone chooses **Forgot password?** or **Change password**.                                              |
| `stylenome-password-changed` | `noreply@` | Your Stylenome password was changed    | An emailed link changed the password of an account.                                                       |

Resend keeps the sender, subject and text, so you can change them there without a deploy. Stylenome refers to each template by name and fills in `LINK`, `SITE` with the host of `STYLENOME_WEB_ORIGIN`, and `CODE` in `stylenome-login` and `stylenome-sign-up`. Resend refuses to send a template with a missing variable.

## Set it up

1. Add your domain under [Domains](https://resend.com/domains) and publish the DNS records it lists. Once the domain is verified, every address on it can send. You do not create addresses.
2. Create the templates under [Templates](https://resend.com/templates). For each one, enter the name, sender and subject from the table, paste the matching file from [infrastructure/resend](../infrastructure/resend) into the body, and publish it. Resend derives the alias from the name, so keep the names exact. If you set email up earlier, add [register.html](../infrastructure/resend/register.html) as `stylenome-register`, and [admin-login.html](../infrastructure/resend/admin-login.html) if you use the admin panel.
3. Create an [API key](https://resend.com/api-keys) with **Sending access**, limited to that domain.
4. Save the key in `.env` and restart the API. On a server, that is `~/stylenome/.env`, followed by a deploy.

```sh
RESEND_API_KEY=
```

To check it, ask for a login link on the login page. The email appears under [Emails](https://resend.com/emails), and the API logs `Email sent`. After a failure it logs `Email not sent` with the reason from Resend.

`auth@` and `noreply@` only send. Replies are lost unless the domain also receives mail.

## How links and codes work

- A login, confirmation or reset link works once, for one hour. A newer email replaces the older one.
- An address gets at most three login or reset emails an hour, and at most three for signing up. Sign-up says when its limit is reached, so it counts apart.
- Login and sign-up emails also carry a code of eight digits, for reading them on another device. Using the link or the code ends both. After five wrong tries only the link still works.
- An emailed link waits for a click on the page, because mail scanners open links and would use them up.
- The API keeps only hashes, in memory. Restarting it ends open links and codes.
- A new password logs the account out everywhere else and lifts a lock from failed logins.
- Asking for an email gives the same answer for every address, so it does not reveal who has an account.
- With sign-up open, an unknown address requesting a login link gets a registration reminder at most once an hour. It opens the sign-up form with the email filled in. It contains no code or token, creates no account and leaves a pending confirmation intact. Password reset requests never send reminders.
- An account that was created by email has no password. **Change password** in the sessions dialog adds one.
- Links point to `STYLENOME_WEB_ORIGIN`. In local mode they open only on the computer that runs Stylenome.
- On a server, the public domain refuses sign-ups unless you [let anyone sign up](deployment/caddy.md#let-anyone-sign-up). Login links, codes and password resets work there and never create an account.
