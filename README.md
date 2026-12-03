# MED – Health Locker | Web Development Capstone

React + TypeScript + Vite frontend, Express REST API and MongoDB document database. The original visual assets and UI are retained; the backend persistence layer is rewritten using the official MongoDB Node.js driver. The submission starts with a new database, not the original user's records.

## Local setup

Requirements: Node.js 22 LTS or compatible newer version, npm, and a running MongoDB server (local or Atlas).

1. Copy `.env.example` to `.env`. Set `MONGODB_URI`, `MONGODB_DB`, and a strong random `JWT_SECRET`. Never commit `.env`.
2. `npm install` (generates the dependency lockfile locally).
3. `npm run dev:all` — browse http://localhost:5173; API at http://localhost:3001/api/health.
4. `npm run build` then `npm run server` to serve the built website and API together.
5. `npm test` for the supplied frontend tests. Use `docs/Capstone_Report.docx` for the manual verification plan.

Alternatively, `docker compose up -d mongo` starts a localhost-only MongoDB development instance. Do not use that unauthenticated container for production.

## Modules

Registration, login, OTP demonstration, optional Google OAuth, MFA, medical report metadata and private file upload, consultation requests, notifications, profile, admin console, health library and a placeholder AI assistant (not connected to an AI service). The first registered user becomes administrator; enable MFA to access the admin console.

## MongoDB

Collections: `users`, `reports`, `consult_requests`, `notifications`, `ai_messages`, `audit_log`, `otp_codes`, `auth_tokens`, and `counters`. Indexed numeric IDs preserve the existing frontend contract; report IDs are strings. Files remain on disk outside public assets. Search uses escaped case-insensitive document filters instead of the original full-text ranking. No SQLite runtime is required. Back up MongoDB and private uploads separately using access-controlled storage.

## Privacy and limitations

Use synthetic data only for demonstrations. Real medical records, existing database files, credentials and backups were deliberately excluded. The application is an educational prototype, not a clinically validated or production-certified health service. Real email/SMS/Google integration requires separately configured providers. MongoDB runtime and full browser flows require local verification before submission; the migration was syntax-checked, not integration-tested here.
