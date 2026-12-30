# Google and GitHub login

These two buttons are optional. They go through [Clerk](https://clerk.com), which confirms an address and nothing more. Accounts, sessions and designs stay in your installation. Without Clerk's keys the buttons are not shown, and nothing of Clerk is loaded.

## Set it up

1. Create an application at [dashboard.clerk.com](https://dashboard.clerk.com). Turn on Google and GitHub, and turn off phone, username and password. Leave **Sign-up with email** on, because without it Clerk stores no address.
2. Copy both keys from **API keys** into `.env` and restart the API. Set both or neither.

```sh
CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
```

A development instance (`pk_test_`) works at once on your computer, with credentials that Clerk shares between its users. A public domain needs more:

3. Create the production instance for your domain and add the DNS records from its **Domains** page. On Cloudflare, set them to **DNS only**.
4. Create your own [Google](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google) and [GitHub](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/github) apps with the callback address that Clerk shows, and enter their credentials in Clerk.
5. Put the production keys (`pk_live_`, `sk_live_`) in the server's `~/stylenome/.env` and deploy.

## How it works

- The browser loads Clerk's script from your instance's own address, only after a click on one of the buttons.
- The API checks the signature, issuer, expiry and origin of Clerk's token. Then it asks Clerk for the user and accepts only a verified main email address.
- That address logs in to the account that already uses it. A new account is created only from the sign-up page, and never on a server that is private to its first account.
- Clerk's own session ends right after that. Logging out, session lists and expiry work as for every other login.

Clerk keeps the name, address and login times of whoever uses a button. Its script also leaves cookies and local storage entries in the browser from the first click, even when the login is not finished. The built-in [privacy policy](../apps/web/src/pages/privacy.astro) says both, so keep that if you write your own.
