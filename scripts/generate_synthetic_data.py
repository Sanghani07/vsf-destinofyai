import requests
import json
import math
import random
from typing import List, Dict, Any

API_KEY = "dev_api_key_secret_123456"
BASE_URL = "http://localhost:8000/api/v1"
HEADERS = {
    "X-API-Key": API_KEY,
    "Content-Type": "application/json"
}

# Physical parameters for path loss simulation
PTX = -30.0        # Reference RSSI at 1 meter (dBm)
N_EXP = 2.4        # Path loss exponent
FLOOR_HEIGHT = 4.0 # Height of each floor in meters

def calculate_distance_3d(x1: float, y1: float, f1: int, x2: float, y2: float, f2: int) -> float:
    z1 = f1 * FLOOR_HEIGHT
    z2 = f2 * FLOOR_HEIGHT
    return math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2 + (z1 - z2) ** 2)

def simulate_rssi(dist: float, noise_std: float = 2.0) -> int:
    if dist < 1.0:
        dist = 1.0
    rssi = PTX - 10.0 * N_EXP * math.log10(dist)
    # Add shadowing noise
    rssi += random.normalvariate(0, noise_std)
    # Clamp to valid bounds
    return int(max(-100, min(-10, rssi)))

def main():
    print("Generating synthetic hospital dataset...")
    
    # 1. Create Hospital
    hospital_name = f"Synthetic General Hospital {random.randint(100, 999)}"
    res = requests.post(f"{BASE_URL}/hospitals", headers=HEADERS, json={"name": hospital_name})
    if res.status_code != 201:
        print(f"Failed to create hospital: {res.text}")
        return
        
    hospital_data = res.json()
    hospital_id = hospital_data["id"]
    print(f"Created Hospital: {hospital_name} (ID: {hospital_id})")

    # 2. Define Access Points
    # 6 Access Points distributed across 3 floors
    aps = [
        {"bssid": "00:11:22:33:44:01", "ssid": "HOSP-WIFI-AP1", "floor": 0, "x": 5.0, "y": 5.0},
        {"bssid": "00:11:22:33:44:02", "ssid": "HOSP-WIFI-AP2", "floor": 0, "x": 45.0, "y": 45.0},
        {"bssid": "00:11:22:33:44:03", "ssid": "HOSP-WIFI-AP3", "floor": 1, "x": 5.0, "y": 45.0},
        {"bssid": "00:11:22:33:44:04", "ssid": "HOSP-WIFI-AP4", "floor": 1, "x": 45.0, "y": 5.0},
        {"bssid": "00:11:22:33:44:05", "ssid": "HOSP-WIFI-AP5", "floor": 2, "x": 25.0, "y": 25.0},
        {"bssid": "00:11:22:33:44:06", "ssid": "HOSP-WIFI-AP6", "floor": 2, "x": 10.0, "y": 20.0},
    ]

    print("Registering Access Points...")
    for ap in aps:
        payload = {
            "hospital_id": hospital_id,
            "bssid": ap["bssid"],
            "ssid": ap["ssid"],
            "floor": ap["floor"],
            "x": ap["x"],
            "y": ap["y"],
            "is_active": True
        }
        res = requests.post(f"{BASE_URL}/access-points", headers=HEADERS, json=payload)
        if res.status_code != 201:
            print(f"Failed to create AP {ap['bssid']}: {res.text}")
            return
            
    print(f"Registered {len(aps)} Access Points.")

    # 3. Create Fingerprints (Grid Survey)
    # Floor 0, 1, 2
    # Grid of coordinates (x, y) from 0 to 50 in steps of 10
    print("Generating and importing fingerprint grid...")
    fingerprints = []
    
    for floor in [0, 1, 2]:
        for x in range(0, 51, 10):
            for y in range(0, 51, 10):
                # For each point, record multiple signal samples from each AP
                # Let's record 3 measurement scans per coordinate to simulate multiple samples
                for sample in range(3):
                    wifi_meas = []
                    for ap in aps:
                        # Calculate 3D distance between fingerprint coordinate and AP coordinate
                        dist = calculate_distance_3d(float(x), float(y), floor, ap["x"], ap["y"], ap["floor"])
                        # RSSI calculation
                        rssi = simulate_rssi(dist, noise_std=1.5)
                        # Only record if within range
                        if rssi > -95:
                            wifi_meas.append({
                                "bssid": ap["bssid"],
                                "rssi": rssi
                            })
                            
                    if wifi_meas:
                        fingerprints.append({
                            "floor": floor,
                            "x": float(x),
                            "y": float(y),
                            "wifi": wifi_meas
                        })

    # Bulk Import fingerprints
    res = requests.post(f"{BASE_URL}/fingerprints/hospital/{hospital_id}/import", headers=HEADERS, json=fingerprints)
    if res.status_code != 201:
        print(f"Failed to import fingerprints: {res.text}")
        return
        
    print(res.json()["message"])
    
    # Save hospital ID in config file or print for simulator to read
    with open("scripts/synthetic_hospital_config.json", "w") as f:
        json.dump({
            "hospital_id": hospital_id,
            "hospital_name": hospital_name,
            "aps": aps
        }, f, indent=4)
    print("Synthetic calibration dataset created successfully. Config saved to scripts/synthetic_hospital_config.json.")

if __name__ == "__main__":
    main()
