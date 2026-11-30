# ReRoot — Old Roots. New Beginnings.

ReRoot is a multilingual, voice-first knowledge-preservation prototype. Contributors document skills in their own words, retain original audio and photographs, and choose whether to publish a structured learning module. Learners can discover published modules, save them, track completion, and share credited creations in ReRoot Stories.

The approved landing page and authentication design remain in `ReRoot.jsx`. The dashboards and supporting UI are in `src/`. The project is an original hackathon prototype; it does not ship with seeded users or sample content.

## Requirements

- Node.js 24 or newer (the application uses the built-in `node:sqlite` module)
- npm
- Docker and the Docker Compose plugin for containerized setup

No API key or `.env` file is required for local or Docker startup.

## Run locally

```sh
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://127.0.0.1:5173`). The Vite development server proxies API and protected media requests to the Express server on port 3000.

For a production-style local run:

```sh
npm run build
npm start
```

Open `http://localhost:3000`. The server initializes the SQLite schema automatically and serves the built frontend. By default, local runtime data is stored in `data/reroot.sqlite` and uploaded files in `uploads/`.

Optional local settings may be placed in `.env` (copy `.env.example` as a starting point). The server loads it when started. Do not commit `.env` or private data.

## Docker Compose

```sh
docker compose up --build
```

Open `http://localhost:3000`. SQLite data and uploaded media persist in the named `reroot-data` and `reroot-uploads` volumes. The service exposes port 3000 and includes an HTTP health check.

To stop the service while retaining data, run `docker compose down`. To intentionally remove both persistent volumes and their data, run `docker compose down -v`.

## Main journey

1. Choose English, Kannada, or Hindi, then register as a Contributor or Learner.
2. Contributors begin with a voice-first conversation in their selected language. They can speak with browser recognition or type/edit each answer, including with Wispr Flow dictation. The opening narration becomes the description; the assistant collects a title and category, then saves each answer as a draft.
3. The rule-based interviewer asks one missing-section question at a time (materials, tools, preparation, steps, tips, mistakes, safety, and regional variations). Original audio and photographs can be added to the draft, then contributors review and edit the populated form before publishing. Completeness reflects documented sections, not factual accuracy.
4. Contributors review the learning module and explicitly consent before publishing. Any missing fields remain marked as incomplete; ReRoot does not fill them in.
5. Learners can search/filter real published modules, view attribution and attached media, bookmark modules, and track completion.
6. Learners can share a creation with text, voice, or photographs, link it to a learning module for contributor credit, and interact through likes and comments. Contributors can view related community creations.

## Architecture

- **Frontend:** React 19, Vite, `lucide-react`; same-origin JSON and multipart API requests.
- **Backend:** Node.js 24, Express 5, Helmet, `express-session`, and `bcryptjs`.
- **Persistence:** SQLite via Node's built-in `node:sqlite`. Schema setup runs on server startup; sessions are stored in SQLite and survive server restarts.
- **Media:** Validated image/audio uploads are stored outside the database. Protected routes require a session; unpublished contribution media is visible only to its contributor.
- **Authentication:** Email or phone identifiers, bcrypt password hashes, role-protected operations, HttpOnly/SameSite session cookies, logout and server-side session invalidation. Passwords are never stored in browser storage.
- **AI interviewer:** The conversational contributor flow uses rule-based questions and requires no external service. The backend retains an optional OpenAI-compatible question endpoint; only contribution text is sent when an authenticated API request explicitly opts in and the provider is configured.

## Optional configuration

See `.env.example`.

- `SESSION_SECRET`: optional cookie-signing secret. If omitted, a random secret is stored in the persistent SQLite settings table, so sessions remain valid after restart when the database volume is retained.
- `COOKIE_SECURE=true`: require HTTPS for the session cookie.
- `TRUST_PROXY=true`: enable one trusted proxy hop; only set this when deployed behind a trusted reverse proxy.
- `AI_PROVIDER=openai`, `OPENAI_API_KEY`, `OPENAI_MODEL`: optional server-side question generation. The contributor conversation uses rule-based questions and does not require these values.
- `PORT`, `DATABASE_PATH`, `UPLOADS_DIR`: server port and storage locations; defaults are 3000, `data/reroot.sqlite`, and `uploads/`.

For production, provide a strong `SESSION_SECRET`, TLS, trusted proxy configuration where applicable, backups for both database and media volumes, and an operational privacy/retention policy.

## Tests and build

```sh
npm test
npm run build
```

The API tests cover registration/login validation, duplicate accounts, hashed passwords, session persistence across server restart, logout, role enforcement, media validation, contribution publishing, learner discovery/progress, and credited Stories with comments and likes.

## Limitations

- Browser speech recognition and speech synthesis availability/language quality depend on the browser and operating system. Text input remains available when recognition is unsupported.
- Recording requires microphone permission and a secure browser context (localhost is treated as secure by browsers).
- Optional API-based questions require an external provider, network access, and an API key. The default rule-based interviewer is not an AI model and does not verify the truth of submissions.
- There is no automatic translation service; users contribute in English, Kannada, or Hindi, and content stays in its selected language.
- This is a hackathon prototype, not a production-hardened deployment. It does not include email/phone verification, account recovery, moderation tooling, rate limiting, or automated content safety review.
