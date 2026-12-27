# Email

Email is optional. With a [Resend](https://resend.com) API key, Stylenome emails links for sign-up and forgotten passwords. Without one it sends nothing, sign-up asks for a password directly, and a forgotten password cannot be reset.

| Template                     | Sender     | Subject                                | Sent when                                                                                         |
| ---------------------------- | ---------- | -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `stylenome-sign-up`          | `auth@`    | Finish creating your Stylenome account | Someone signs up. The account is created once they open the link and choose a password.           |
| `stylenome-password-reset`   | `auth@`    | Reset your Stylenome password          | Someone asks for a new password for an account, or signs up with an address that already has one. |
| `stylenome-password-changed` | `noreply@` | Your Stylenome password was changed    | An emailed link changed the password of an account.                                               |

Resend keeps the sender, subject and text, so you can change them there without a deploy. Stylenome refers to each template by name and fills in two variables: `LINK`, and `SITE` with the host of `STYLENOME_WEB_ORIGIN`. Resend refuses to send a template with a missing variable.

## Set it up

1. Add your domain under [Domains](https://resend.com/domains) and publish the DNS records it lists. Once the domain is verified, every address on it can send. You do not create addresses.
2. Create the three templates under [Templates](https://resend.com/templates). For each one, enter the name, sender and subject from the table, paste the file with the same name from [infrastructure/resend](../infrastructure/resend) into the body, and publish it. Resend derives the alias from the name, so keep the names exact.
3. Create an [API key](https://resend.com/api-keys) with **Sending access**, limited to that domain.
4. Save the key in `.env` and restart the API. On a server, that is `~/stylenome/.env`, followed by a deploy.

```sh
RESEND_API_KEY=
```

To check it, choose **Forgot password?** on the login page. The email appears under [Emails](https://resend.com/emails), and the API logs `Email sent`. After a failure it logs `Email not sent` with the reason from Resend.

`auth@` and `noreply@` only send. Replies are lost unless the domain also receives mail.

## How links work

- A link works once, for one hour. A newer link replaces the older one, and an address gets three an hour at most.
- The API keeps only a hash of each link, in memory. Restarting it ends open links.
- A new password logs the account out everywhere else and lifts a lock from failed logins.
- **Forgot password?** gives the same answer for every address, so it does not reveal who has an account.
- Links point to `STYLENOME_WEB_ORIGIN`. In local mode they open only on the computer that runs Stylenome.
- On a server, the public domain still refuses sign-ups. Resetting a password works there and never creates an account.
