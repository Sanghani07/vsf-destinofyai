import pytest
from uuid import uuid4
from fastapi.testclient import TestClient

API_KEY = "dev_api_key_secret_123456"
HEADERS = {"X-API-Key": API_KEY}

def test_health_and_readiness(client: TestClient):
    # Health check
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "OK"

    # Readiness check (will succeed since we initialized DB and mock/fallback Redis)
    res = client.get("/ready")
    assert res.status_code == 200
    assert res.json()["status"] == "HEALTHY"


def test_unauthorized_endpoints(client: TestClient):
    # Unauthorized due to missing key
    res = client.post("/api/v1/hospitals", json={"name": "No Key Hospital"})
    assert res.status_code == 401

    # Forbidden due to invalid key
    res = client.post("/api/v1/hospitals", headers={"X-API-Key": "wrong_key"}, json={"name": "Bad Key Hospital"})
    assert res.status_code == 403


def test_hospital_crud(client: TestClient):
    # Create
    res = client.post("/api/v1/hospitals", headers=HEADERS, json={"name": "Saint Jude Hospital"})
    assert res.status_code == 201
    hosp = res.json()
    assert hosp["name"] == "Saint Jude Hospital"
    hosp_id = hosp["id"]

    # Duplicate create
    res = client.post("/api/v1/hospitals", headers=HEADERS, json={"name": "Saint Jude Hospital"})
    assert res.status_code == 400

    # List
    res = client.get("/api/v1/hospitals", headers=HEADERS)
    assert res.status_code == 200
    names = [h["name"] for h in res.json()]
    assert "Saint Jude Hospital" in names

    # Delete
    res = client.delete(f"/api/v1/hospitals/{hosp_id}", headers=HEADERS)
    assert res.status_code == 200
    
    # Verify deleted
    res = client.get("/api/v1/hospitals", headers=HEADERS)
    names = [h["name"] for h in res.json()]
    assert "Saint Jude Hospital" not in names


def test_access_points_crud(client: TestClient, seeded_data):
    hospital_id = str(seeded_data["hospital"].id)
    
    # Register AP
    res = client.post("/api/v1/access-points", headers=HEADERS, json={
        "hospital_id": hospital_id,
        "bssid": "AA:BB:CC:DD:EE:FF",
        "ssid": "TEST_AP_4",
        "floor": 1,
        "x": 15.0,
        "y": 15.0,
        "is_active": True
    })
    assert res.status_code == 201
    ap = res.json()
    assert ap["bssid"] == "AA:BB:CC:DD:EE:FF"
    ap_id = ap["id"]

    # Duplicate register
    res = client.post("/api/v1/access-points", headers=HEADERS, json={
        "hospital_id": hospital_id,
        "bssid": "AA:BB:CC:DD:EE:FF",
        "floor": 1
    })
    assert res.status_code == 400

    # List
    res = client.get(f"/api/v1/access-points/hospital/{hospital_id}", headers=HEADERS)
    assert res.status_code == 200
    bssids = [a["bssid"] for a in res.json()]
    assert "AA:BB:CC:DD:EE:FF" in bssids

    # Update
    res = client.patch(f"/api/v1/access-points/{ap_id}", headers=HEADERS, json={"x": 20.0, "is_active": False})
    assert res.status_code == 200
    assert res.json()["x"] == 20.0
    assert not res.json()["is_active"]

    # Delete
    res = client.delete(f"/api/v1/access-points/{ap_id}", headers=HEADERS)
    assert res.status_code == 200


def test_fingerprints_crud_and_import_export(client: TestClient, seeded_data):
    hospital_id = str(seeded_data["hospital"].id)

    # 1. Create Fingerprint
    res = client.post("/api/v1/fingerprints", headers=HEADERS, json={
        "hospital_id": hospital_id,
        "floor": 1,
        "x": 25.0,
        "y": 25.0,
        "wifi": [
            {"bssid": "11:22:33:44:55:01", "rssi": -50},
            {"bssid": "11:22:33:44:55:02", "rssi": -65}
        ]
    })
    assert res.status_code == 201
    fp = res.json()
    assert fp["x"] == 25.0
    assert fp["floor"] == 1
    fp_id = fp["id"]

    # 2. List fingerprints
    res = client.get(f"/api/v1/fingerprints/hospital/{hospital_id}", headers=HEADERS)
    assert res.status_code == 200
    assert len(res.json()) > 0

    # 3. Export
    res = client.get(f"/api/v1/fingerprints/hospital/{hospital_id}/export", headers=HEADERS)
    assert res.status_code == 200
    dataset = res.json()
    assert len(dataset) > 0
    assert "floor" in dataset[0]

    # Delete fingerprint
    res = client.delete(f"/api/v1/fingerprints/{fp_id}", headers=HEADERS)
    assert res.status_code == 200


def test_positioning_update_flow(client: TestClient, seeded_data):
    hospital_id = str(seeded_data["hospital"].id)
    
    # Scan closely matching (10, 10) on Floor 1
    scan_payload = {
        "device_id": "TEST_DEVICE_001",
        "hospital_id": hospital_id,
        "timestamp": "2026-07-18T10:30:12Z",
        "wifi": [
            {"bssid": "11:22:33:44:55:01", "rssi": -42},
            {"bssid": "11:22:33:44:55:02", "rssi": -72}
        ]
    }

    res = client.post("/api/v1/location/update", headers=HEADERS, json=scan_payload)
    assert res.status_code == 200
    data = res.json()
    assert data["device_id"] == "TEST_DEVICE_001"
    assert data["position"]["floor"] == 1
    assert abs(data["position"]["x"] - 10.0) < 5.0
    assert abs(data["position"]["y"] - 10.0) < 5.0
    assert data["status"] == "SUCCESS"
    assert data["confidence"] > 0.40

    # Scan with empty wifi data
    bad_payload = {
        "device_id": "TEST_DEVICE_001",
        "hospital_id": hospital_id,
        "timestamp": "2026-07-18T10:30:12Z",
        "wifi": [],
        "mode": "REAL_TRACKING"
    }
    res = client.post("/api/v1/location/update", headers=HEADERS, json=bad_payload)
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "LOCATING"
    assert data["position"] is not None

    # Scan with empty wifi data - after stale timeout (e.g. 30s later)
    stale_payload = {
        "device_id": "TEST_DEVICE_001",
        "hospital_id": hospital_id,
        "timestamp": "2026-07-18T10:30:42Z",
        "wifi": [],
        "mode": "REAL_TRACKING"
    }
    res2 = client.post("/api/v1/location/update", headers=HEADERS, json=stale_payload)
    assert res2.status_code == 200
    data2 = res2.json()
    assert data2["status"] == "SIGNAL_UNAVAILABLE"
    assert data2["position"] is None


def test_websocket_connection(client: TestClient):
    # Establish WebSocket subscription connection
    # Note: TestClient supports WebSocket simulation
    with client.websocket_connect(f"/api/v1/ws/location/TEST_DEVICE_WS?api_key={API_KEY}") as websocket:
        # Just connecting is a success, we don't expect initial data until broadcast is sent
        pass
