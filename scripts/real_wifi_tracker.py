import subprocess
import re
import time
import httpx
from datetime import datetime, timezone
import sys
import os
import ctypes
from ctypes import wintypes

# Ensure app is on path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app.database.session import SessionLocal
from app.database.models import Hospital, AccessPoint, Fingerprint, FingerprintMeasurement

API_KEY = "dev_api_key_secret_123456"
BASE_URL = "http://localhost:8000/api/v1"
HEADERS = {
    "X-API-Key": API_KEY,
    "Content-Type": "application/json"
}

class GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_ulong),
        ("Data2", ctypes.c_ushort),
        ("Data3", ctypes.c_ushort),
        ("Data4", ctypes.c_ubyte * 8)
    ]

class WLAN_INTERFACE_INFO(ctypes.Structure):
    _fields_ = [
        ("InterfaceGuid", GUID),
        ("strInterfaceDescription", ctypes.c_wchar * 256),
        ("isState", ctypes.c_uint)
    ]

class WLAN_INTERFACE_INFO_LIST(ctypes.Structure):
    _fields_ = [
        ("dwNumberOfItems", ctypes.c_ulong),
        ("dwIndex", ctypes.c_ulong),
        ("InterfaceInfo", WLAN_INTERFACE_INFO * 1)
    ]

try:
    wlanapi = ctypes.windll.wlanapi
except Exception:
    wlanapi = None

def force_wifi_scan():
    """Forces Windows WLAN AutoConfig to perform a fresh Wi-Fi scan."""
    if not wlanapi:
        return False
    try:
        negotiated_version = wintypes.DWORD()
        client_handle = wintypes.HANDLE()
        ret = wlanapi.WlanOpenHandle(2, None, ctypes.byref(negotiated_version), ctypes.byref(client_handle))
        if ret != 0:
            return False
            
        pInterfaceList = ctypes.POINTER(WLAN_INTERFACE_INFO_LIST)()
        ret = wlanapi.WlanEnumInterfaces(client_handle, None, ctypes.byref(pInterfaceList))
        if ret != 0:
            wlanapi.WlanCloseHandle(client_handle, None)
            return False
            
        interface_list = pInterfaceList.contents
        for i in range(interface_list.dwNumberOfItems):
            info = ctypes.cast(
                ctypes.addressof(interface_list.InterfaceInfo) + i * ctypes.sizeof(WLAN_INTERFACE_INFO),
                ctypes.POINTER(WLAN_INTERFACE_INFO)
            ).contents
            wlanapi.WlanScan(client_handle, ctypes.byref(info.InterfaceGuid), None, None, None)
            
        wlanapi.WlanFreeMemory(pInterfaceList)
        wlanapi.WlanCloseHandle(client_handle, None)
        return True
    except Exception as e:
        print(f"Failed to trigger scan via ctypes: {e}")
        return False

def scan_wifi():
    """Runs netsh wlan show networks mode=bssid and parses results."""
    # 1. Trigger an active Wi-Fi scan
    if force_wifi_scan():
        # Allow time for card to listen to channel beacons
        time.sleep(1.5)

    try:
        output = subprocess.check_output(
            "netsh wlan show networks mode=bssid",
            shell=True,
            text=True,
            errors="ignore"
        )
    except Exception as e:
        print(f"Error running netsh: {e}")
        return []

    networks = []
    current_ssid = None
    
    for line in output.splitlines():
        line = line.strip()
        if not line:
            continue
        
        # Parse SSID
        ssid_match = re.match(r"^SSID\s+\d+\s+:\s+(.*)$", line)
        if ssid_match:
            current_ssid = ssid_match.group(1).strip()
            continue
            
        # Parse BSSID
        bssid_match = re.match(r"^BSSID\s+\d+\s+:\s+([0-9a-fA-F:-]{17})$", line)
        if bssid_match:
            bssid = bssid_match.group(1).strip().upper()
            networks.append({
                "ssid": current_ssid or "Unknown",
                "bssid": bssid,
                "signal_pct": 0
            })
            continue
            
        # Parse Signal %
        signal_match = re.search(r"Signal\s+:\s+(\d+)%", line)
        if signal_match and networks:
            networks[-1]["signal_pct"] = int(signal_match.group(1))

    # Convert Signal % to RSSI (dBm)
    for nw in networks:
        pct = nw["signal_pct"]
        # RSSI = (percentage / 2) - 100
        nw["rssi"] = int((pct / 2.0) - 100.0)
        
    return networks

def update_database_with_real_bssids(real_bssids):
    """Maps the detected real BSSIDs to the synthetic ones in the database for the demo hospital."""
    db = SessionLocal()
    try:
        h = db.query(Hospital).filter(Hospital.name == "Parul University Atal Bhawan A1").first()
        if not h:
            print("Demo hospital 'Parul University Atal Bhawan A1' not found in database.")
            return False
            
        print(f"\nDemo Hospital Found: {h.name} ({h.id})")
        
        # Get all Access Points currently in the table
        aps = db.query(AccessPoint).filter(AccessPoint.hospital_id == h.id).all()
        if not aps:
            print("No Access Points found for this hospital.")
            return False
            
        existing_bssids = {ap.bssid for ap in aps}
        
        # Filter new real BSSIDs that are not already in the database
        new_real_bssids = [b for b in real_bssids if b not in existing_bssids]
        
        if not new_real_bssids:
            print("All detected real BSSIDs are already mapped in the database.")
            return True
            
        print(f"Mapping {len(new_real_bssids)} new real BSSID(s) to synthetic APs in the database...")
        
        # Find APs that still have synthetic BSSIDs (starting with 00:11:22:99:)
        synthetic_aps = [ap for ap in aps if ap.bssid.startswith("00:11:22:99:")]
        
        for idx, real_bssid in enumerate(new_real_bssids):
            if idx >= len(synthetic_aps):
                break
            target_ap = synthetic_aps[idx]
            old_bssid = target_ap.bssid
            
            print(f"Mapping: {old_bssid} -> {real_bssid} ({target_ap.ssid or 'no-ssid'})")
            
            # Update AccessPoint
            target_ap.bssid = real_bssid
            
            # Update FingerprintMeasurements matching old_bssid
            measurements = db.query(FingerprintMeasurement).join(Fingerprint).filter(
                Fingerprint.hospital_id == h.id,
                FingerprintMeasurement.bssid == old_bssid
            ).all()
            for m in measurements:
                m.bssid = real_bssid
                
        db.commit()
        print("Database updated successfully with new real BSSIDs!\n")
        return True
    except Exception as e:
        db.rollback()
        print(f"Error updating database: {e}")
        return False
    finally:
        db.close()

def main():
    print("=== Real-time Local Wi-Fi Positioning Tracker ===")
    
    # 1. Scan Wi-Fi to find real BSSIDs
    print("Scanning surrounding Wi-Fi networks...")
    visible_networks = scan_wifi()
    if not visible_networks:
        print("No Wi-Fi networks detected. Make sure your Wi-Fi is turned on.")
        return
        
    print("\nDetected Surrounding Wi-Fi Networks:")
    for nw in visible_networks:
        print(f" - SSID: {nw['ssid']:<20} | BSSID: {nw['bssid']} | Signal: {nw['signal_pct']}% ({nw['rssi']} dBm)")
        
    # Get unique BSSIDs sorted by signal strength (strongest first)
    unique_bssids = []
    seen = set()
    for nw in sorted(visible_networks, key=lambda x: x["rssi"], reverse=True):
        if nw["bssid"] not in seen:
            seen.add(nw["bssid"])
            unique_bssids.append(nw["bssid"])
            
    # 2. Update local database
    success = update_database_with_real_bssids(unique_bssids)
    if not success:
        print("Could not update database with real BSSIDs. Exiting.")
        return

    # Hospital ID
    db = SessionLocal()
    h = db.query(Hospital).filter(Hospital.name == "Parul University Atal Bhawan A1").first()
    hospital_id = str(h.id)
    db.close()

    device_id = "REAL_DEV"
    print(f"Starting tracking loop. Posting real Wi-Fi scans for Device: '{device_id}' to Positioning Engine...")
    print(f"Open this URL in your browser to see your live position on the map:")
    print(f"-> http://localhost:5173/s/FF6QuyRxOGB_?device={device_id}")
    print("\nPress Ctrl+C to stop.\n")

    # 3. Tracking Loop
    client = httpx.Client()
    try:
        while True:
            scan = scan_wifi()
            # Filter scan to only include mapped BSSIDs
            payload_wifi = []
            for nw in scan:
                if nw["bssid"] in unique_bssids:
                    payload_wifi.append({
                        "bssid": nw["bssid"],
                        "rssi": nw["rssi"]
                    })
            
            if not payload_wifi:
                print(f"[{datetime.now().strftime('%H:%M:%S')}] No mapped Wi-Fi signal detected around you.")
                time.sleep(3)
                continue
                
            payload = {
                "device_id": device_id,
                "hospital_id": hospital_id,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "wifi": payload_wifi
            }
            
            try:
                res = client.post(
                    f"{BASE_URL}/location/update?filter_type=kalman",
                    headers=HEADERS,
                    json=payload
                )
                if res.status_code == 200:
                    data = res.json()
                    pos = data["position"]
                    print(f"[{datetime.now().strftime('%H:%M:%S')}] Position: ({pos['x']:.2f}, {pos['y']:.2f}) | Floor: {pos['floor']} | Conf: {data['confidence']:.2f}")
                else:
                    print(f"[{datetime.now().strftime('%H:%M:%S')}] Error: {res.status_code} - {res.text}")
            except Exception as e:
                print(f"[{datetime.now().strftime('%H:%M:%S')}] Failed to post to positioning engine: {e}")
                
            time.sleep(3)
    except KeyboardInterrupt:
        print("\nStopped tracking.")

if __name__ == "__main__":
    main()
