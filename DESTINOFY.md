# DestinofyAI — Next-Gen AI Indoor Navigation Platform 🏥📍

**DestinofyAI** ek advanced **AI-powered indoor navigation system** hai jo hospitals, multi-story buildings, shopping malls, airports, aur large venues ke liye turn-by-turn indoor map guidance provide karta hai.

Patients ya visitors ko **koi mobile app download karne ki zaroorat nahi hoti** — bas entrance par laga QR code scan karo, apni manzil (Destination) type ya voice me bolo (jaise *"Cardiology"*, *"Dr. Mehta"*, *"X-Ray Lab"*), aur browser me hi interactive step-by-step map aur voice navigation shuru ho jati hai.

Live Application: **[www.destinofyai.com](https://www.destinofyai.com)**

---

## 🌟 Key Features & Capabilities (Destinofy Kya Hai & Kya Karta Hai)

### 1. 📲 Zero App Download (App-Less Navigation)
- Visitors ya Patients ko Play Store / App Store se koi app install nahi karni padti.
- Entrance par lage QR Code ko scan karte hi web browser me instant navigation open hoti hai.

### 2. 🗣️ Multilingual Voice & Text Navigation
- 5 Languages support: **English, Hindi (हिंदी), Gujarati (ગુજરાતી), Marathi (मराठी), Tamil (தமிழ்)**.
- Voice Navigation (Speech Synthesis) har turn aur step ko aawaz me bol kar batata hai (e.g. *"20 meters aage chalein aur left turn lein"*).

### 3. 🎯 AI Natural Language Destination Search
- OpenAI GPT-4o integration ki madad se natural language search support karta hai.
- Agar patient sirf *"Mera pet dard kar raha hai"* ya *"Heart doctor"* bole, toh AI intent analyze karke patient ko sahi department (Gastroenterology / Cardiology) ka rasta dikhata hai.

### 4. 🧭 Real-Time Motion Tracking & Sensor Fusion
- **Pedestrian Dead Reckoning (PDR)**: Smartphone ke Accelerometer & Gyroscope sensor se real physical walking steps detect karke user pin ko corridor par aage badhata hai.
- **Wi-Fi RSSI / RTT & IP Subnet Triangulation**: Hospital Wi-Fi Access Points aur Subnet se indoor location detect aur refine karta hai.
- **Automatic Path Trimming**: Jaise-jaise patient aage badhta hai, purana rasta map se trim hota jata hai aur current step auto-scroll hota hai.

### 5. 🗺️ Interactive Multi-Floor Navigation & Multi-Building Graph
- Elevators (Lifts), Stairs (Sidiya), aur Ramps ke dwara automatic floor-switching support.
- Shortest path calculation (Dijkstra's Algorithm) jisse kam se kam waqt me destination tak pahuncha ja sake.

### 6. 🛠️ Hospital Admin Suite & Interactive Map Editor
- **Floor Plan Upload**: PDF ya High-Res image floor plans upload karne ki facility.
- **Visual Graph Editor**: Canvas/SVG editor jisme rooms, corridors, entry points, lifts ko drag & drop karke connect kar sakte hain.
- **QR Code Generator**: Har entrance, elevator, aur main gate ke liye customized QR codes generate aur export kar sakte hain.
- **Analytics & Query Logs**: Hospital management dekh sakti hai ki konse departments me sabse zyada log navigate kar rahe hain.

---

## 🏗️ Architecture & Technology Stack

| Layer | Technologies Used |
|---|---|
| **Frontend** | React 18, Vite, TypeScript, TailwindCSS, Lucide Icons, Web Speech API, HTML5 Canvas/SVG |
| **Node Backend** | Node.js, Express.js, MongoDB (Mongoose), JWT Auth, Cloudinary (Images), Resend (OTP Email) |
| **Python Engine** | Python 3.12, FastAPI, WebSockets (`wss://ai.destinofyai.com`), NumPy / SciPy, Dijkstra Routing Engine |
| **Database** | MongoDB (Production Data & Admin Users) + SQLite / PostgreSQL (Access Points & Fingerprints) |
| **Deployment** | GCP VM (`34.131.225.87`), PM2 Process Manager, Nginx SSL Proxy (Certbot HTTPS/WSS) |

---

## 🚀 How DestinofyAI Works (Step-by-Step Patient Flow)

```mermaid
graph TD
    A["1. Patient Scans QR Code at Hospital Entrance"] --> B["2. Browser Opens DestinofyAI Web App"]
    B --> C["3. Patient Searches Destination (Text or Voice)"]
    C --> D["4. AI / Dijkstra Algorithm Calculates Shortest Route"]
    D --> E["5. Turn-by-Turn Map & Voice Navigation Begins"]
    E --> F["6. Sensors & PDR Track Patient Walking Steps"]
    F --> G["7. Auto Floor Switch on Lifts/Stairs"]
    G --> H["8. 🎉 Arrival Notification at Destination Room"]
```

---

## 🛠️ Local Development Setup

### System Requirements
- Node.js `v20+`
- Python `3.10+`
- MongoDB (`localhost:27017` or Atlas)

### Steps to Run Locally

```bash
# 1. Clone repository
git clone https://github.com/Sanghani07/destinofyai.git
cd destinofy

# 2. Install Node dependencies
npm install

# 3. Build shared types package
npm run build:shared

# 4. Start Node Backend + React Client
npm run dev

# 5. Start Python Positioning Engine (in separate terminal)
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python start_detached.py
```

- **Client Web UI**: `http://localhost:5173`
- **Node Backend API**: `http://localhost:5000`
- **Python Engine**: `http://localhost:8000`

---

## 📞 Support & Contact

- **Product Name**: DestinofyAI
- **Live Website**: [https://www.destinofyai.com](https://www.destinofyai.com)
- **Official Contact Email**: [destinofyai@gmail.com](mailto:destinofyai@gmail.com)
- **SuperAdmin Account**: `sanghani.ved007@gmail.com`
