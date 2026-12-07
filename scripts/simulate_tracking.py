import asyncio
import httpx
import json
import math
import random
import time
from datetime import datetime, timezone
import websockets
from typing import List, Dict, Any

API_KEY = "dev_api_key_secret_123456"
BASE_URL = "http://localhost:8000/api/v1"
WS_URL = "ws://localhost:8000/api/v1/ws/location"
HEADERS = {
    "X-API-Key": API_KEY,
    "Content-Type": "application/json"
}

# Load path loss settings
PTX = -30.0
N_EXP = 2.4
FLOOR_HEIGHT = 4.0

def calculate_distance_3d(x1: float, y1: float, f1: int, x2: float, y2: float, f2: int) -> float:
    z1 = f1 * FLOOR_HEIGHT
    z2 = f2 * FLOOR_HEIGHT
    return math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2 + (z1 - z2) ** 2)

def simulate_rssi(dist: float, noise_std: float = 3.0) -> int:
    """Simulate RSSI with slightly higher noise (3.0 dB) for realistic testing."""
    if dist < 1.0:
        dist = 1.0
    rssi = PTX - 10.0 * N_EXP * math.log10(dist)
    # Add shadowing noise
    rssi += random.normalvariate(0, noise_std)
    return int(max(-100, min(-10, rssi)))

async def ws_listener(device_id: str):
    """Listens to WebSocket updates in the background."""
    uri = f"{WS_URL}/{device_id}?api_key={API_KEY}"
    try:
        async with websockets.connect(uri) as websocket:
            print(f"[WS Listener] Subscribed to real-time updates for device {device_id}")
            while True:
                msg = await websocket.recv()
                data = json.loads(msg)
                print(f"[WS Live Stream] Device: {data['device_id']}, Floor: {data['floor']}, Pos: ({data['x']:.2f}, {data['y']:.2f}), Conf: {data['confidence']:.2f}")
    except asyncio.CancelledError:
        pass
    except Exception as e:
        print(f"[WS Listener] Disconnected or error: {e}")

async def run_simulation():
    # Load hospital config
    try:
        with open("scripts/synthetic_hospital_config.json", "r") as f:
            config = json.load(f)
    except FileNotFoundError:
        print("Error: synthetic_hospital_config.json not found. Run generate_synthetic_data.py first!")
        return

    hospital_id = config["hospital_id"]
    aps = config["aps"]
    device_id = f"SIMDEV_{random.randint(1000, 9999)}"
    
    # Predefined walking route: coordinates (x, y, floor)
    # Starts on Floor 1, walks, transitions to Floor 2, walks.
    route = [
        # Floor 1 Walk
        (5.0, 5.0, 1),
        (10.0, 8.0, 1),
        (15.0, 12.0, 1),
        (20.0, 15.0, 1),
        (25.0, 20.0, 1),
        (30.0, 25.0, 1),
        (35.0, 30.0, 1),
        (40.0, 35.0, 1),
        
        # Floor Transition (e.g. Elevator/Stairs jump)
        (40.0, 35.0, 2),
        
        # Floor 2 Walk
        (35.0, 35.0, 2),
        (30.0, 32.0, 2),
        (25.0, 28.0, 2),
        (20.0, 22.0, 2),
        (15.0, 15.0, 2),
        (10.0, 10.0, 2)
    ]

    print(f"\n--- Starting Tracking Simulation for Device {device_id} ---")
    
    # Start WebSocket listener in background
    listener_task = asyncio.create_task(ws_listener(device_id))
    await asyncio.sleep(1.0)  # Wait for WS to connect

    errors = []
    floor_matches = 0
    total_steps = len(route)
    
    async with httpx.AsyncClient() as client:
        for idx, (tx, ty, tf) in enumerate(route):
            print(f"\n[Step {idx + 1}/{total_steps}] True Position: ({tx}, {ty}, Floor {tf})")
            
            # Generate noisy RSSI scan at current position
            wifi_scan = []
            for ap in aps:
                dist = calculate_distance_3d(tx, ty, tf, ap["x"], ap["y"], ap["floor"])
                rssi = simulate_rssi(dist)
                if rssi > -95:  # Only report APs that are detectable
                    wifi_scan.append({
                        "bssid": ap["bssid"],
                        "rssi": rssi
                    })

            payload = {
                "device_id": device_id,
                "hospital_id": hospital_id,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "wifi": wifi_scan
            }

            # Send scan to positioning API
            start_api = time.time()
            res = await client.post(
                f"{BASE_URL}/location/update?filter_type=kalman", 
                headers=HEADERS, 
                json=payload
            )
            api_latency = (time.time() - start_api) * 1000
            
            if res.status_code != 200:
                print(f"API Error ({res.status_code}): {res.text}")
                continue

            est_data = res.json()
            est_pos = est_data["position"]
            ex, ey, ef = est_pos["x"], est_pos["y"], est_pos["floor"]
            conf = est_data["confidence"]
            status = est_data["status"]

            # Calculate error
            pos_err = math.sqrt((ex - tx) ** 2 + (ey - ty) ** 2)
            errors.append(pos_err)
            
            floor_match = (ef == tf)
            if floor_match:
                floor_matches += 1

            print(f"Estimated Position: ({ex:.2f}, {ey:.2f}, Floor {ef}) | Conf: {conf:.2f} | Status: {status}")
            print(f"Error: {pos_err:.2f}m | Floor Match: {floor_match} | API Latency: {api_latency:.1f}ms")
            
            # Pause between updates to simulate real human walking speed (1.5 seconds)
            await asyncio.sleep(1.5)

    # Cancel listener
    listener_task.cancel()
    try:
        await listener_task
    except asyncio.CancelledError:
        pass

    # Calculate metrics
    if errors:
        mean_err = sum(errors) / len(errors)
        median_err = sorted(errors)[len(errors) // 2]
        sorted_errors = sorted(errors)
        idx_95 = int(len(sorted_errors) * 0.95)
        err_95 = sorted_errors[min(idx_95, len(sorted_errors) - 1)]
        floor_acc = (floor_matches / total_steps) * 100.0

        print("\n" + "="*50)
        print("SIMULATION RESULTS & METRICS SUMMARY")
        print("="*50)
        print(f"Total Steps Simulated:    {total_steps}")
        print(f"Mean Positioning Error:   {mean_err:.2f} meters")
        print(f"Median Positioning Error: {median_err:.2f} meters")
        print(f"95th Percentile Error:    {err_95:.2f} meters")
        print(f"Floor Detection Accuracy: {floor_acc:.1f}%")
        print("="*50 + "\n")
    else:
        print("Simulation completed with no successful updates.")

if __name__ == "__main__":
    asyncio.run(run_simulation())
