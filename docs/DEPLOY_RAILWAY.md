# Put the app online with Railway

This gives the app a permanent public link such as `https://blood-bank-production.up.railway.app`
that works on any phone or computer. Your localhost setup keeps working exactly as before.

**Why Railway:** one website hosts both the app and its MySQL database, with a free plan
(no credit card, $5 of usage each month). On the free plan the app goes to sleep after about
10 minutes with no visitors, so the first visit after a quiet spell takes 10 to 30 seconds to load.
If the month's $5 runs out, the app stops until the next month (data is kept). The Hobby plan
($5/month) removes the sleeping.

**Email:** Railway's free and Hobby plans block normal email (SMTP), so Mailpit and Gmail SMTP
will not work there. The app sends email through **Brevo** instead (free, 300 emails a day),
using its HTTPS API.

What the code does for hosting (already done, nothing to change):

- `Dockerfile` tells Railway how to build and start the app.
- On every start it runs `npm run start:hosted`: creates the tables if missing, makes sure
  the reference data and first admin exist, then starts the server.
- It reads the database from one variable, `MYSQL_URL`.
- `TRUST_PROXY=1` plus an `https://` `APP_URL` make login cookies Secure behind Railway's HTTPS.
- `MAIL_DRIVER=brevo` sends email through Brevo.

---

## Step 1: Get a Brevo API key (for email)

1. Go to <https://www.brevo.com> and sign up for the free plan.
2. Open **Settings** (top right) > **Senders, Domains & IPs** > **Senders** > **Add a sender**.
   Enter your name and the email address you want mail to come from (your Gmail is fine).
   Brevo emails you a code. Enter it to verify the sender.
3. Open **Settings** > **SMTP & API** > **API Keys** > **Generate a new API key**.
   Name it `blood-bank` and copy the key (it starts with `xkeysib-`). Keep it secret.

Mail sent "from" a Gmail address without your own domain may land in Spam. Tell testers to check Spam.

## Step 2: Create the Railway project

1. Go to <https://railway.com> and click **Sign in** > **Continue with GitHub**.
   (Signing in with GitHub also verifies the account. Without it, Railway limits outbound
   connections and email would fail.)
2. Click **New Project** > **Deploy from GitHub repo** and pick the `blood-bank-system` repository.
   If Railway asks, click **Configure GitHub App** and allow it to see that repository.
   Railway finds the `Dockerfile` and starts building. The first build fails or waits: that is
   normal, because the database and settings are not added yet.
3. In the same project, click **+ Create** (or **+ New**) > **Database** > **Add MySQL**.
   A second box called **MySQL** appears.

## Step 3: Give the app its settings

1. Click the app's box (named after the repository) > **Variables** tab > **Raw Editor**.
2. Paste this, then change the values marked `CHANGE`:

   ```
   NODE_ENV=production
   MYSQL_URL=${{MySQL.MYSQL_URL}}
   TRUST_PROXY=1
   SESSION_SECRET=CHANGE_to_a_long_random_string_of_at_least_32_characters
   SEED_ADMIN_USERNAME=sysadmin
   SEED_ADMIN_EMAIL=CHANGE_your_email@gmail.com
   SEED_ADMIN_PASSWORD=CHANGE_a_strong_password_like_Blood@Bank2026
   SEED_ADMIN_FULL_NAME=System Administrator
   MAIL_DRIVER=brevo
   BREVO_API_KEY=CHANGE_xkeysib-your-key
   MAIL_FROM=Blood Bank <CHANGE_the_sender_you_verified_in_brevo@gmail.com>
   APP_URL=https://example.com
   ```

   To make a random `SESSION_SECRET`, run this in Command Prompt and copy the output:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

3. Click **Update Variables**. Leave `MYSQL_URL` exactly as written: Railway fills it in
   from the MySQL box. (If your database box has a different name, use that name instead of `MySQL`.)

## Step 4: Get the public link

1. Still in the app's box, open **Settings** > **Networking** > **Generate Domain**.
   If it asks for a port, enter `8080`.
2. Copy the link it shows, for example `blood-bank-production.up.railway.app`.
3. Go back to **Variables**, change `APP_URL` to that link with `https://` in front
   (for example `APP_URL=https://blood-bank-production.up.railway.app`), and save.
   Email links (verify email, donor alerts) use this address.
4. Railway redeploys. Open **Deployments** and wait for **Active** (a few minutes).
   The **Deploy Logs** should end with `Blood Bank API listening on ...`.

## Step 5: Use it

1. Open your link. Sign in with `SEED_ADMIN_USERNAME` and `SEED_ADMIN_PASSWORD`.
2. Check `https://YOUR-LINK/api/health`: it should show `"database":"connected"`.
3. Share the link. It works on phones and other computers.

The online database starts empty (apart from the admin and reference data). It does not copy
the data on your PC.

---

## Updating the online app later

Push new code to the GitHub repository. Railway rebuilds and redeploys automatically. A new version that changes the tables needs a fresh database.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Deploy log: `Invalid configuration in server/.env` | A variable is missing or wrong. The lines below it name the variable. |
| Deploy log: `Cannot reach MySQL` | Check `MYSQL_URL=${{MySQL.MYSQL_URL}}` and that the MySQL box is running. |
| Sign-in works, then you are signed out at once | `APP_URL` must start with `https://` and `TRUST_PROXY=1` must be set. |
| No emails arrive | Check Spam. Check the sender in `MAIL_FROM` is verified in Brevo. Deploy logs show `Brevo refused the email` with the reason. |
| Page takes 30 seconds to open | The free plan was asleep. Later visits are fast. |

Not used online: `npm run backup`/`restore` and the `ops/windows` scripts are for the Windows PC.
Railway's MySQL can be backed up from its **Backups** tab on paid plans. SMS messages (log driver)
are written to the container's `server/logs/sms.log`, which is reset on each deploy.

## Without GitHub: upload from your PC with the Railway CLI

Do Steps 1, 2.1, 3 and 4 above, but in Step 2.2 choose **Empty Project** and add an
**Empty Service** instead of a GitHub repo. Then in Command Prompt, inside the project folder:

```bat
npm install -g @railway/cli
railway login
railway link
railway up
```

`railway link` asks which project and service to use. Run `railway up` again after each change.
