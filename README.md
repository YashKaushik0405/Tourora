# Tourora — Discover Jharkhand

Tourora is a tourism discovery and itinerary-planning web application focused on Jharkhand. It brings destination discovery, local food and culture, festivals, and a personal trip-itinerary demo together in one responsive interface.

> **Project status:** Portfolio/demo application. The AI planner generates suggestions from a curated destination list; the itinerary feature does not make hotel or transport reservations, issue tickets, or process payments.

## Features

- **Discover page:** Introductory Jharkhand tourism experience and featured destinations.
- **Destinations:** Browse destination cards and use the destination search/filter interface.
- **Food & culture:** Explore food and cultural highlights from the region.
- **Festivals & events:** Browse the events section.
- **AI trip planner:** Generate a time-blocked Jharkhand itinerary from trip length, start city, pace, budget style, and interests; export activities to a calendar file.
- **User accounts:** Register and sign in with email/password; optional Google sign-in can be configured with a Google OAuth Web Client ID.
- **Saved places:** Save and manage places in a personal wishlist.
- **Dashboard:** View saved places and itinerary items.
- **Theme and responsive layout:** Includes a theme toggle and layouts adapted for smaller screens.

## Tech Stack

- **Frontend:** HTML5, CSS3, JavaScript
- **Backend:** Node.js (built-in HTTP modules), OpenAI Responses API integration
- **Data storage:** JSON file persistence (`backend/data/database.json`)
- **Authentication:** Email/password with scrypt password hashing; optional Google Identity Services sign-in with server-side ID-token verification
- **Version control:** Git and GitHub

The backend uses Node.js built-in modules and does not require third-party server packages.

## Project Structure

```text
Tourora/
├── assets/                 # Destination and website images
├── backend/
│   └── server.js           # HTTP server, API routes and backend logic
├── index.html              # Discover / home page
├── places.html             # Destinations page
├── foods.html              # Food and culture page
├── events.html             # Festivals and events page
├── bookings.html           # AI itinerary planner and saved trip form
├── planner.js              # AI plan form, schedule rendering, calendar export
├── dashboard.html          # User dashboard
├── script.js               # Frontend interactions and API calls
├── style.css               # Shared styling and responsive layout
├── BACKEND.md              # Backend setup and API notes
├── SOURCES.md              # Sources and photo credits
├── package.json            # Node scripts and runtime requirement
└── .gitignore
```

## Requirements

- Node.js **20 or newer**
- A modern web browser
- Internet connection only for optional Google sign-in and any externally loaded Google sign-in resources

Check your Node.js version:

```bash
node --version
```

## Run Locally

1. Clone the repository:

   ```bash
   git clone https://github.com/YashKaushik0405/Tourora.git
   ```

2. Move into the project directory:

   ```bash
   cd Tourora
   ```

3. Start the server:

   ```bash
   npm start
   ```

4. Open the application in your browser:

   ```text
   http://127.0.0.1:4173
   ```

Keep the terminal running while using the application. Do not open the HTML files directly using a `file://` URL; the frontend uses the local server for API requests and account sessions.

For development with automatic server restart:

```bash
npm run dev
```

## Optional: Configure Google Sign-In

Email/password registration and sign-in are available through the local backend. Google sign-in is optional and requires a Google OAuth **Web application Client ID**.

1. Create or select a project in the [Google Cloud Console](https://console.cloud.google.com/auth/clients).
2. Configure the OAuth consent screen and create an OAuth client with application type **Web application**.
3. Add this origin to **Authorized JavaScript origins**:

   ```text
   http://127.0.0.1:4173
   ```

4. In the same PowerShell terminal used to start the app, set the Client ID and start the server:

   ```powershell
   $env:GOOGLE_CLIENT_ID="YOUR_CLIENT_ID"
   npm start
   ```

Use the public Client ID value ending in `.apps.googleusercontent.com`. Do not put a client secret in frontend code or commit secrets to GitHub. More details are available in [BACKEND.md](BACKEND.md).

## Configure the AI planner

The AI trip planner uses the OpenAI Responses API. Set OPENAI_API_KEY in the server environment before starting Tourora; the key stays on the backend and must never be committed. You can set OPENAI_MODEL to select another compatible model. Without a key, the rest of Tourora remains available and the AI planner shows a setup message. API use may incur provider charges.

PowerShell example:

    $env:OPENAI_API_KEY="YOUR_API_KEY"
    $env:OPENAI_MODEL="gpt-5.4-mini"
    npm start

## Backend API

The backend exposes these routes:

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /api/health | Health check |
| GET | /api/config | Public client configuration and AI planner availability |
| POST | /api/auth/register | Register an account |
| POST | /api/auth/login | Sign in with email/password |
| POST | /api/auth/google | Sign in with a verified Google ID token |
| POST | /api/auth/logout | End the current session |
| GET | /api/auth/me | Get the current account/session |
| POST | /api/ai/plan | Generate a validated AI itinerary (signed-in account required) |
| GET | /api/bookings | List itinerary items |
| POST | /api/bookings | Add an itinerary item |
| DELETE | /api/bookings/:id | Remove an itinerary item |
| GET | /api/wishlist | Get saved places |
| PUT | /api/wishlist | Update saved places |
## Data and Security Notes

- Account and itinerary data are stored locally by the server in `backend/data/database.json` when the application runs. This generated data file is excluded from Git by `.gitignore`.
- Passwords are hashed using Node.js `scrypt`; session cookies are configured as HttpOnly and same-site.
- The included setup is intended for local demonstration and portfolio review. It is **not production deployment configuration** and does not include production-grade hosting, email verification, password reset, real booking inventory, or payment processing.
- Never commit passwords, OAuth client secrets, private keys, or personal user data to the repository.

## Sources and Credits

See [SOURCES.md](SOURCES.md) for source references and image credits.

## Future Improvements

- Deploy the frontend and backend to a production hosting environment.
- Move persistent data to a managed database.
- Add automated tests and API validation coverage.
- Add verified real-world travel information and clearly sourced transport/accommodation integrations.
- Improve accessibility and add broader automated responsive testing.

## Repository

[GitHub — YashKaushik0405/Tourora](https://github.com/YashKaushik0405/Tourora)
