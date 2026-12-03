# SAP Automation Monitoring & Analytics Platform

An enterprise-grade full-stack JavaScript/TypeScript web application that converts the monolithic SAP GUI Python automation into modular Node.js services and provides a modern React monitoring dashboard.

## Architecture

```text
sap-monitoring-platform/
├── backend/
│   ├── src/
│   │   ├── automation/         # SAP GUI COM automation, login/logoff, screen reader, screenshots, reports, 17 transactions
│   │   ├── config/             # Environment & MongoDB connection
│   │   ├── controllers/        # Express REST API controllers
│   │   ├── middleware/         # JWT auth & error handling
│   │   ├── models/             # 10 Mongoose schemas
│   │   ├── notifications/      # Outlook COM & SMTP email service
│   │   ├── routes/             # API routes
│   │   ├── scheduler/          # Persistent node-cron scheduler
│   │   ├── services/           # Automation runner & WebSocket live updates
│   │   └── server.js           # Entry point
│   ├── .env.example
│   └── package.json
└── frontend/
    ├── src/
    │   ├── components/         # KPI cards, badges, screenshot modal, live banner
    │   ├── hooks/              # WebSocket realtime execution hook
    │   ├── layouts/            # Sidebar + header + theme toggle
    │   ├── pages/              # Dashboard, Systems, Transactions, Cancelled Txns, Scheduler, History, Reports, Settings
    │   ├── services/           # Axios client with JWT interceptor
    │   ├── store/              # Redux Toolkit slices
    │   └── App.tsx
    └── package.json
```

## Covered SAP Transactions (17 Total)
`ST06`, `ST02`, `SM21`, `ST22`, `SM12`, `SM13`, `SM37`, `SM50`, `SM51`, `SM66`, `SICK`, `SP01`, `SMQ1`, `SMQ2`, `SM58`, `WE02`, `DBACOCKPIT`

## Setup & Running

### 1. Backend
```bash
cd backend
cp .env.example .env
# Edit .env with your MongoDB URI, JWT_SECRET, and SAP/Mail credentials
npm install
npm start
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` and sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `backend/.env` (default: `admin@sapmonitor.local` / `Admin@123`).

### 3. CLI Execution (Optional)
```bash
cd backend
npm run run-automation
# or specific transactions:
node src/cli/runOnce.js --only=st06,st02,sm37
```
