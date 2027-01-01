# School & Office Static QR Attendance & Admin Web App

Full-stack web application for schools, offices, and organizations to manage members, permanent static QR code attendance, admin-configurable late cutoff times, real one-time Email OTP verification, live attendance monitoring, and monthly PDF reports.

- **Zero dummy / seed data:** Every database table and dashboard starts 100% empty until the Admin creates an organization, sets a cutoff time, and adds members.
- **No hardcoded cutoff times:** The Admin sets the Late Cutoff Time directly in the dashboard.
- **Permanent Static QR Code:** Bound to the organization's `static_qr_token`. Adding, editing, or deleting members never changes the printed QR code.
- **Secrets isolated in `config.env`:** Ignored by Git via `.gitignore` and ready for Render environment variables.

---

## Project Structure

```text
.
├── backend/
│   ├── server.js                 # Loads config.env, connects DB, starts Express
│   ├── app.js                    # CORS, JSON parser, logging, routes, error handling
│   ├── package.json              # dev (nodemon) and start (node) scripts
│   ├── config.env.example        # Environment variable template
│   ├── db/
│   │   ├── schema.sql            # PostgreSQL schema (no seed data)
│   │   ├── index.js              # pg Pool + schema verification
│   │   └── migrate.js            # Standalone schema migration script
│   ├── middleware/
│   │   ├── auth.middleware.js    # JWT verification (Bearer header / httpOnly cookie)
│   │   └── error.middleware.js   # Clean 404 and error handler
│   ├── routes/
│   │   ├── auth.routes.js
│   │   ├── organization.routes.js
│   │   ├── members.routes.js
│   │   ├── scan.routes.js
│   │   └── reports.routes.js
│   ├── controllers/
│   │   ├── auth.controller.js
│   │   ├── organization.controller.js
│   │   ├── members.controller.js
│   │   ├── scan.controller.js
│   │   └── reports.controller.js
│   ├── services/
│   │   ├── email.service.js      # Real Email OTP (SMTP / Gmail / Resend)
│   │   ├── push.service.js       # Web Push notifications (VAPID)
│   │   ├── pdf.service.js        # Monthly attendance PDF generator (PDFKit)
│   │   └── realtime.service.js   # Live Admin Panel SSE broadcaster
│   └── utils/
│       ├── datetime.js
│       ├── otp.js
│       └── validators.js
├── frontend/
│   ├── vite.config.js            # /api proxy -> http://localhost:8000/api
│   ├── package.json              # dev, build, preview scripts
│   ├── config.env.example        # Optional VITE_API_BASE_URL for Render
│   └── src/
│       ├── App.jsx
│       ├── main.jsx
│       ├── styles.css
│       ├── lib/api.js
│       ├── context/AuthContext.jsx
│       ├── pages/
│       │   ├── AuthPage.jsx
│       │   ├── DashboardPage.jsx
│       │   └── ScanPage.jsx
│       └── components/
│           ├── MembersTab.jsx
│           ├── SettingsQrTab.jsx
│           └── ReportsTab.jsx
├── .gitignore
└── README.md
```

---

## 1. Ubuntu Local Setup

### Prerequisites
- Node.js 18+ and npm
- PostgreSQL 14+

### Step 1: Create an empty PostgreSQL database
```bash
sudo -u postgres psql -c "CREATE DATABASE qr_attendance;"
```

### Step 2: Configure `backend/config.env`
```bash
cd backend
cp config.env.example config.env
```

Open `backend/config.env` and fill in your real values:
- `DATABASE_URL` — e.g. `postgresql://postgres:YOUR_PASSWORD@localhost:5432/qr_attendance`
- `JWT_SECRET` — generate a random secret:
  ```bash
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```
- `FRONTEND_URL` — `http://localhost:5173`
- **Real Email OTP** (required for member verification):
  - **SMTP / Gmail (default):** Set `EMAIL_PROVIDER=smtp`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASS` (use a Gmail **App Password**, not your normal password), and `SMTP_FROM`.
  - **Resend:** Set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `SMTP_FROM`.
- **Optional Google Sign-In:** Set `GOOGLE_CLIENT_ID` from Google Cloud Console. Leave blank if unused.

### Step 3: Install dependencies & start the Backend
```bash
cd backend
npm install
npm run dev
```
The backend loads `config.env`, verifies the empty PostgreSQL schema, and runs on `http://localhost:8000`.

### Step 4: Install dependencies & start the Frontend (new terminal)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`. Vite proxies `/api/*` directly to `http://localhost:8000/api/*`.

---

## 2. Testing Real SMS / Email OTP & QR Scanning Flow

1. Sign up as an Admin at `http://localhost:5173/auth`. Your workspace starts completely empty (0 members, 0 logs, no cutoff time).
2. Open **Static QR & Cutoff Time** tab -> set your Late Cutoff Time and save.
3. Open **Members** tab -> enter Member Name and Email Address.
4. Click **Add & Send Email OTP**. Check the member's inbox, enter the 6-digit OTP, and click **Verify** for instant verification.
5. Download your **Static QR Code (PNG)** and open `/scan/<static_qr_token>` on a mobile browser:
   - First scan by a verified member records Check-In (`On Time` or `Late` against the Admin cutoff time), pushes live to the Admin Panel, and displays **"Done"**.
   - A second/accidental scan keeps the first record untouched and displays **"Already Scanned"**.
   - Tapping **Check Out** records departure time once; tapping again displays **"Already Scanned"**.
6. Open **Monthly Report** tab -> select month/year and click **Download PDF**.

---

## 3. Pushing to GitHub

Verify `config.env` is NOT tracked before committing:
```bash
git init
git status        # confirm backend/config.env is NOT listed
git add .
git commit -m "Initial commit: QR Attendance & Admin Web App"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

---

## 4. Render Deployment Checklist (Future Deployment — Do Not Deploy Now)

### Backend Web Service (Render)
- **Root Directory:** `backend`
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Environment Variables:** Copy all keys from `backend/config.env.example`:
  - `NODE_ENV=production`
  - `PORT` (Render sets this dynamically; `server.js` reads `process.env.PORT`)
  - `DATABASE_URL` (Render PostgreSQL Internal/External URL)
  - `DATABASE_SSL=true`
  - `FRONTEND_URL=https://YOUR-FRONTEND.onrender.com`
  - `JWT_SECRET`
  - `JWT_EXPIRES_IN=7d`
  - `APP_TIMEZONE` (optional, e.g. `Asia/Kolkata`)
  - `GOOGLE_CLIENT_ID` (optional)
  - `EMAIL_PROVIDER` + corresponding SMTP or Resend keys
  - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (optional Web Push)

### Frontend Static Site (Render)
- **Root Directory:** `frontend`
- **Build Command:** `npm install && npm run build`
- **Publish Directory:** `dist`
- **Environment Variable:**
  - `VITE_API_BASE_URL=https://YOUR-BACKEND.onrender.com`
- **Rewrite Rule (SPA routing for `/scan/:token`):**
  - Source: `/*` -> Destination: `/index.html` (Action: Rewrite)
