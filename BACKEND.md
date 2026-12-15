# Tourora backend

Tourora now runs as a local full-stack app using Node.js built-in modules. It does not require paid APIs or install extra packages.

## Start the app

1. Install Node.js 20 or newer if it is not already installed.
2. Open a terminal in the project folder.
3. Run `npm start`.
4. Open `http://127.0.0.1:4173` in your browser. Keep the terminal open while using the site.

Do not open the HTML files directly with `file://`; account sessions and API requests need the local web server.

## Enable Google sign-in (free)

Google Identity Services is implemented using Google’s official rendered sign-in button. No paid Google API or API key is used. Google requires a web OAuth Client ID, which identifies the website and is safe to publish; the backend verifies the Google ID token signature and audience before creating a Tourora session.

1. In [Google Cloud Console](https://console.cloud.google.com/auth/clients), create or select a project and configure the OAuth consent screen.
2. Create an OAuth client with application type **Web application**.
3. Add `http://127.0.0.1:4173` to **Authorized JavaScript origins**.
4. Copy the Client ID (the public value ending in `.apps.googleusercontent.com`). Do not add or publish a client secret for this sign-in flow.
5. In the same PowerShell window where you start Tourora, run `$env:GOOGLE_CLIENT_ID="YOUR_CLIENT_ID"` and then `npm start`.
6. Open `http://127.0.0.1:4173`, click **Sign in**, and use **Continue with Google**.

The sign-in modal explains how to configure the Client ID when the setting is missing. Google’s sign-in script and certificate verification require an internet connection. Google’s setup guide requires a web Client ID and allows localhost/IP origins for development: [Google Identity Services setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) and [server-side ID token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).

## Configure the AI planner

Set OPENAI_API_KEY in the same terminal before running npm start. The key is read only by the backend and must not be placed in frontend code or committed. Optionally set OPENAI_MODEL; the default is gpt-5.4-mini. The planner uses the OpenAI Responses API with structured output, validates each generated place and time block against a curated catalog, and limits each signed-in account to five plan requests per minute. Provider API usage may incur charges. Without a key, other Tourora features continue to work.

PowerShell example:

    $env:OPENAI_API_KEY="YOUR_API_KEY"
    $env:OPENAI_MODEL="gpt-5.4-mini"
    npm start

## Included backend features

- Email/password account registration and sign-in with scrypt password hashing.
- Optional Google sign-in with server-side ID-token signature and audience verification (requires the free web OAuth Client ID above).
- HttpOnly, same-site session cookies with server-side session records.
- Account-specific saved places and trip itineraries.
- AI-generated itinerary schedules with curated place IDs, server-side validation, request timeouts, and per-account rate limits.
- Create and remove itinerary items, with server-side date and traveller validation.
- JSON persistence in `backend/data/database.json`; this local database file is ignored by Git.
- Built-in Node HTTP server and same-origin API. The AI planner uses an optional OpenAI API key; all other core features work without it. No third-party server dependencies are required.

## API routes

- `GET /api/health`
- `GET /api/config` (includes AI planner availability)
- `POST /api/ai/plan` (signed-in users; requires OPENAI_API_KEY)
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/google`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/bookings`, `POST /api/bookings`, `DELETE /api/bookings/:id`
- `GET /api/wishlist`, `PUT /api/wishlist`

This is a local portfolio/demo backend. It stores account data on the machine running the server; it is not configured for public production hosting, email verification, password reset, or real travel reservations/payments.


