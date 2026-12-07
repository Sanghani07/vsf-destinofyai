# Destinofy Real-Time Indoor Positioning Engine
## Developer Integration & API Specification Guide

This guide provides end-to-end integration instructions for Developers connecting **Web App**, **Mobile App (Android / iOS / React Native / Flutter)**, and **Backend Services** to the Destinofy Wi-Fi Indoor Positioning Engine.

---

## 1. System Architecture & Base Endpoints

- **Live Production Domain**: `https://ai.destinofyai.com`
- **Secure WebSocket Host**: `wss://ai.destinofyai.com`
- **API Version Prefix**: `/api/v1`
- **Interactive Swagger OpenAPI Docs**: `https://ai.destinofyai.com/api/v1/docs`
- **Default Dev API Key**: `dev_api_key_secret_123456`

```
  +--------------------------------+               +--------------------------------------+
  | Mobile / Web Client            |  Wi-Fi Scans  | Destinofy Python Positioning Engine  |
  | (React / React Native / Native)| ------------> | (https://ai.destinofyai.com)         |
  |                                | <-----------  | - Multilateration & WKNN             |
  |                                |  (X, Y) Pos   | - Corridor Map-Matching Math         |
  +--------------------------------+               +--------------------------------------+
                 |                                                   |
                 | API Queries                                       | History & AP Scans
                 v                                                   v
  +---------------------------------------------------------------------------------------+
  | Client Main Application Backend (Node.js / Python / Laravel / Java)                   |
  +---------------------------------------------------------------------------------------+
```

---

## 2. Real-Time Location Stream (WebSocket Integration)

For **live walking navigation** and continuous tracking on a hospital floor plan map, use the WebSocket connection.

### WebSocket Connection Details
- **URL**: `wss://ai.destinofyai.com/api/v1/ws/location/{device_id}?api_key=dev_api_key_secret_123456`
- Replace `{device_id}` with a unique device identifier (e.g. `patient_mobile_123` or UUID).

---

### A. Client Payload: Sending Wi-Fi Scan Data
Send this JSON payload every **1.0 to 2.5 seconds** over the open WebSocket connection:

```json
{
  "action": "scan",
  "hospital_id": "parul_atal_bhawan_a1",
  "wifi_access_points": [
    { "bssid": "AA:BB:CC:DD:EE:01", "rssi": -45, "frequency_mhz": 2412 },
    { "bssid": "AA:BB:CC:DD:EE:02", "rssi": -52, "frequency_mhz": 2412 },
    { "bssid": "AA:BB:CC:DD:EE:03", "rssi": -58, "frequency_mhz": 5200 },
    { "bssid": "AA:BB:CC:DD:EE:04", "rssi": -65, "frequency_mhz": 5200 }
  ]
}
```

#### Field Descriptions:
| Parameter | Type | Required | Description |
|---|---|---|---|
| `action` | `string` | Yes | Must be `"scan"` |
| `hospital_id` | `string` | Yes | Unique Hospital / Building Identifier (e.g. `"parul_atal_bhawan_a1"`) |
| `wifi_access_points` | `Array` | Yes | List of detected Wi-Fi BSSID routers and RSSI values |
| `bssid` | `string` | Yes | MAC address of the Wi-Fi Access Point |
| `rssi` | `integer` | Yes | Received Signal Strength Indicator in dBm (e.g. `-45`) |

---

### B. Server Response: Live Coordinates Payload
The positioning engine calculates the exact $(X,Y)$ position, floor level, and nearest room, and streams back:

```json
{
  "event": "location_update",
  "device_id": "patient_mobile_123",
  "x": 45.0,
  "y": 24.5,
  "floor": 1,
  "building": "Atal Bhawan A1",
  "accuracy_meters": 2.7,
  "confidence": 0.88,
  "confidence_level": "HIGH",
  "status": "SUCCESS",
  "method": "wifi_multilateration_fingerprint_hybrid",
  "nearest_room": "Room 114 - OPD Cardiology",
  "corridor_zone": "Right Corridor Centerline"
}
```

#### Confidence Levels & Handling Guide:
- **`HIGH`** ($\ge 0.75$): Position is exact ($< 3\text{m}$ accuracy). Render marker directly on map.
- **`MEDIUM`** ($0.45 - 0.74$): Position is estimated. Show subtle pulse radar ring.
- **`LOW`** ($< 0.45$): Wi-Fi signal weak. Prompt user to select current room manually if needed.

---

### C. Complete Frontend Code Snippets

#### 1. React / TypeScript Hook (`useIndoorPositioning.ts`):

```typescript
import { useEffect, useState } from 'react';

export interface PositionState {
  x: number;
  y: number;
  floor: number;
  accuracyMeters: number;
  confidence: number;
  nearestRoom?: string;
}

export function useIndoorPositioning(deviceId: string, hospitalId: string) {
  const [position, setPosition] = useState<PositionState | null>(null);
  const [status, setStatus] = useState<'CONNECTING' | 'CONNECTED' | 'ERROR'>('CONNECTING');

  useEffect(() => {
    const wsUrl = `wss://ai.destinofyai.com/api/v1/ws/location/${deviceId}?api_key=dev_api_key_secret_123456`;
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      setStatus('CONNECTED');
      // Send Wi-Fi scans periodically
      const interval = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            action: 'scan',
            hospital_id: hospitalId,
            wifi_access_points: [
              { bssid: 'AA:BB:CC:DD:EE:01', rssi: -45 },
              { bssid: 'AA:BB:CC:DD:EE:02', rssi: -55 },
              { bssid: 'AA:BB:CC:DD:EE:03', rssi: -60 }
            ]
          }));
        }
      }, 2000);

      return () => clearInterval(interval);
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.event === 'location_update' || data.x !== undefined) {
        setPosition({
          x: data.x,
          y: data.y,
          floor: data.floor,
          accuracyMeters: data.accuracy_meters || 3.0,
          confidence: data.confidence || 0.8,
          nearestRoom: data.nearest_room
        });
      }
    };

    ws.onerror = (err) => {
      console.error('Positioning WebSocket Error:', err);
      setStatus('ERROR');
    };

    return () => ws.close();
  }, [deviceId, hospitalId]);

  return { position, status };
}
```

---

#### 2. React Native / JavaScript Integration:

```javascript
import WebSocket from 'react-native-websocket';

const POSITIONING_WS_URL = 'wss://ai.destinofyai.com/api/v1/ws/location/device_999?api_key=dev_api_key_secret_123456';

const ws = new WebSocket(POSITIONING_WS_URL);

ws.on('open', () => {
  console.log('Connected to Destinofy Engine');
  
  // Start scanning loop
  setInterval(() => {
    ws.send(JSON.stringify({
      action: 'scan',
      hospital_id: 'parul_atal_bhawan_a1',
      wifi_access_points: getNativeWifiScanResults()
    }));
  }, 2000);
});

ws.on('message', (data) => {
  const position = JSON.parse(data);
  console.log(`Current Map Position: X=${position.x}, Y=${position.y}, Floor=${position.floor}`);
});
```

---

## 3. REST API Reference

### A. One-Off Location Calculation
Compute coordinates for a single scan payload via HTTP POST.

- **Endpoint**: `POST https://ai.destinofyai.com/api/v1/location/update`
- **Headers**: `Content-Type: application/json`
- **Request Body**:
```json
{
  "device_id": "device_123",
  "hospital_id": "parul_atal_bhawan_a1",
  "wifi_scans": [
    { "bssid": "AA:BB:CC:DD:EE:01", "rssi": -48 },
    { "bssid": "AA:BB:CC:DD:EE:02", "rssi": -55 },
    { "bssid": "AA:BB:CC:DD:EE:03", "rssi": -62 }
  ]
}
```
- **Response (200 OK)**:
```json
{
  "device_id": "device_123",
  "hospital_id": "parul_atal_bhawan_a1",
  "x": 45.0,
  "y": 24.5,
  "floor": 1,
  "accuracy_meters": 2.7,
  "confidence": 0.88,
  "nearest_room": "Room 114"
}
```

---

### B. Shortest Path Navigation (A* Corridor Routing)
Calculates straight corridor walking directions between any 2 coordinates or rooms.

- **Endpoint**: `POST https://ai.destinofyai.com/api/v1/location/route`
- **Request Body**:
```json
{
  "hospital_id": "parul_atal_bhawan_a1",
  "start_x": 45.0,
  "start_y": 10.0,
  "start_floor": 1,
  "destination_x": 45.0,
  "destination_y": 40.0,
  "destination_floor": 1
}
```
- **Response (200 OK)**:
```json
{
  "total_distance_meters": 30.0,
  "estimated_walking_time_seconds": 22,
  "path_nodes": [
    { "x": 45.0, "y": 10.0, "floor": 1, "instruction": "Exit room onto Right Corridor" },
    { "x": 45.0, "y": 40.0, "floor": 1, "instruction": "You have arrived at OPD Room 117" }
  ]
}
```

---

### C. Access Points Management (Router Setup)

#### 1. Fetch All Access Points for a Hospital
- **Endpoint**: `GET https://ai.destinofyai.com/api/v1/access-points/hospital/{hospital_id}`
- **Response**:
```json
[
  {
    "id": "ap_101",
    "bssid": "AA:BB:CC:DD:EE:01",
    "ssid": "Parul_Hospital_WiFi",
    "x": 45.0,
    "y": 12.0,
    "floor": 1,
    "tx_power_dbm": -18.0,
    "path_loss_exponent": 2.5
  }
]
```

#### 2. Register New Wi-Fi Access Point
- **Endpoint**: `POST https://ai.destinofyai.com/api/v1/access-points`
- **Request Body**:
```json
{
  "hospital_id": "parul_atal_bhawan_a1",
  "bssid": "AA:BB:CC:DD:EE:05",
  "ssid": "Parul_WiFi_Corridor",
  "x": 45.0,
  "y": 25.0,
  "floor": 1,
  "tx_power_dbm": -18.0,
  "path_loss_exponent": 2.5
}
```

---

### D. System Health Check
- **Endpoint**: `GET https://ai.destinofyai.com/health`
- **Response**: `{"status": "OK", "timestamp": "2026-07-26T15:40:12Z"}`

---

## 4. Backend (Node.js / Express / Python) Integration Code Example

If your backend service needs to trigger navigation or store device location logs:

```javascript
const axios = require('axios');

const DESTINOFY_API_BASE = 'https://ai.destinofyai.com/api/v1';

// Calculate route between user position and doctor office
async function getWalkingRoute(startX, startY, destX, destY) {
  try {
    const response = await axios.post(`${DESTINOFY_API_BASE}/location/route`, {
      hospital_id: 'parul_atal_bhawan_a1',
      start_x: startX,
      start_y: startY,
      start_floor: 1,
      destination_x: destX,
      destination_y: destY,
      destination_floor: 1
    });

    console.log(`Route distance: ${response.data.total_distance_meters}m`);
    return response.data.path_nodes;
  } catch (error) {
    console.error('Error fetching route from Destinofy Engine:', error.message);
    throw error;
  }
}
```

---

## 5. Security & HTTPS/WSS CORS Setup

- All HTTP requests automatically redirect to **`https://`**.
- All WebSocket streams use **`wss://`** with Let's Encrypt TLS encryption.
- **CORS** is enabled for all origins (`*`) by default, allowing mobile apps and web apps to connect directly.

---

## Support & Documentation Links
- **Interactive Swagger UI**: [https://ai.destinofyai.com/api/v1/docs](https://ai.destinofyai.com/api/v1/docs)
- **ReDoc Technical Docs**: [https://ai.destinofyai.com/api/v1/redoc](https://ai.destinofyai.com/api/v1/redoc)
