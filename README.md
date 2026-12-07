# DestinofyAI

AI-powered indoor navigation for hospitals. A patient scans a QR code at the entrance, types or speaks their destination ("Cardiology", "Dr. Mehta", "X-Ray"), and gets a step-by-step 
walking route — no app download required.

Live at **[www.destinofyai.com](https://www.destinofyai.com)**

---

## What it does

**For patients (no login needed)**
- Scan a QR code placed at any hospital entrance
- Type or speak the destination in English, Hindi, Gujarati, Marathi, or Tamil
- Get turn-by-turn walking directions with a visual map
- Voice guidance reads each step aloud in the selected language

**For hospital admins**
- Upload floor plans (PDF or image)
- Draw the navigation graph — place rooms, connect corridors
- Generate QR codes for each entrance
- View query logs and analytics

---

## Project structure

```
client/    React + Vite frontend
server/    Express + Mongoose backend
shared/    Zod schemas and TypeScript types shared by both
```

---

## Running locally

**Requirements**
- Node.js 20+
- MongoDB (local or Atlas free tier)

```bash
# 1. Install all dependencies
npm install

# 2. Build shared types (required before first run)
npm run build:shared

# 3. Copy env files
cp server/.env.example server/.env
cp client/.env.example client/.env

# 4. Fill in server/.env
#    Required: MONGODB_URI
#    Optional: CLOUDINARY_*, OPENAI_API_KEY, RESEND_API_KEY

# 5. Start client and server together
npm run dev
```

- Frontend → `http://localhost:5173`
- Backend → `http://localhost:4000`

---

## What works without external API keys

You can run the full app with just a MongoDB connection:

| Feature | Needs keys? |
|---|---|
| Admin login / registration | No |
| Create venues, floors, locations, edges | No |
| Draw navigation graph | No |
| Generate QR codes | No |
| Patient navigation (English steps) | No |
| Upload floor plan images | Cloudinary |
| Location photos | Cloudinary |
| OTP email verification | Resend |
| Patient query intent matching | OpenAI |

Navigation step text in all 5 languages uses deterministic templates — no OpenAI call, no cost, instant.

---

## Useful scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start client + server in parallel |
| `npm run build` | Build shared → server → client |
| `npm run lint` | Lint all packages |
| `npm run typecheck` | Type-check all packages |

---

## Contact

**DestinofyAI** — [destinofyai@gmail.com](mailto:destinofyai@gmail.com)  
Website: [www.destinofyai.com](https://www.destinofyai.com)
