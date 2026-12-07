import pytest
import numpy as np
from datetime import datetime, timezone

from app.positioning.preprocessing import normalize_bssid, preprocess_scan, align_scan_to_fingerprint_bssids, apply_rssi_normalization
from app.positioning.floor_detection import estimate_floor_raw, apply_floor_hysteresis
from app.positioning.wknn import estimate_position_wknn
from app.positioning.confidence import calculate_positioning_confidence
from app.filtering.outlier_detection import detect_and_handle_outlier
from app.filtering.kalman import KalmanFilter2D
from app.filtering.exponential_moving_average import ExponentialMovingAverage

def test_bssid_normalization():
    assert normalize_bssid("aa-bb-cc-dd-ee-ff") == "AA:BB:CC:DD:EE:FF"
    assert normalize_bssid("AA.BB.CC.11.22.33") == "AA:BB:CC:11:22:33"
    with pytest.raises(ValueError):
        normalize_bssid("invalid-bssid")


def test_preprocess_scan():
    raw_scan = [
        {"bssid": "aa-bb-cc-dd-ee-ff", "rssi": -45},
        {"bssid": "aa-bb-cc-dd-ee-ff", "rssi": -40}, # Duplicate - keep stronger
        {"bssid": "11-22-33-44-55-66", "rssi": -110}, # Out of bounds
        {"bssid": "aa:bb:cc:dd:ee:ff", "rssi": "invalid"} # Invalid type
    ]
    preprocessed = preprocess_scan(raw_scan)
    assert len(preprocessed) == 1
    assert preprocessed[0]["bssid"] == "AA:BB:CC:DD:EE:FF"
    assert preprocessed[0]["rssi"] == -40


def test_align_scan_to_fingerprint_bssids():
    preprocessed_scan = [
        {"bssid": "AA:BB:CC:11:22:33", "rssi": -45},
        {"bssid": "DD:EE:FF:44:55:66", "rssi": -60}
    ]
    fingerprint_bssids = ["AA:BB:CC:11:22:33", "DD:EE:FF:44:55:66", "11:22:33:44:55:66"]
    
    vector = align_scan_to_fingerprint_bssids(preprocessed_scan, fingerprint_bssids, default_missing_rssi=-100)
    
    assert len(vector) == 3
    assert vector[0] == -45.0
    assert vector[1] == -60.0
    assert vector[2] == -100.0


def test_apply_rssi_normalization():
    vector = np.array([-45.0, -100.0, -10.0, -120.0])
    norm = apply_rssi_normalization(vector, min_val=-100.0, max_val=-10.0)
    assert abs(norm[0] - 0.61) < 0.01  # (-45 - (-100)) / 90 = 55/90 = 0.611
    assert norm[1] == 0.0
    assert norm[2] == 1.0
    assert norm[3] == 0.0  # Clipped


def test_estimate_floor_raw():
    preprocessed_scan = [
        {"bssid": "AP1", "rssi": -42},
        {"bssid": "AP2", "rssi": -61}
    ]
    all_fps = [
        {"floor": 1, "x": 10, "y": 10, "wifi": {"AP1": -45, "AP2": -65}},
        {"floor": 2, "x": 20, "y": 20, "wifi": {"AP3": -45}}
    ]
    
    floor, conf = estimate_floor_raw(preprocessed_scan, all_fps)
    assert floor == 1
    assert conf > 0.5


def test_apply_floor_hysteresis():
    # stability threshold = 3
    # Case 1: First scan
    floor, count = apply_floor_hysteresis(raw_floor=1, previous_floor=None, consecutive_count=0, stability_threshold=3)
    assert floor == 1
    assert count == 0
    
    # Case 2: Matching raw floor
    floor, count = apply_floor_hysteresis(raw_floor=1, previous_floor=1, consecutive_count=1, stability_threshold=3)
    assert floor == 1
    assert count == 0
    
    # Case 3: Different raw floor, count increments
    floor, count = apply_floor_hysteresis(raw_floor=2, previous_floor=1, consecutive_count=0, stability_threshold=3)
    assert floor == 1
    assert count == 1
    
    # Case 4: Different raw floor, threshold reached
    floor, count = apply_floor_hysteresis(raw_floor=2, previous_floor=1, consecutive_count=2, stability_threshold=3)
    assert floor == 2
    assert count == 0


def test_estimate_position_wknn():
    # 2 fingerprints in database:
    # Point 1: (10, 10), RSSI: [-40, -80]
    # Point 2: (20, 20), RSSI: [-80, -40]
    ref_points = np.array([[10.0, 10.0], [20.0, 20.0]], dtype=np.float32)
    fingerprint_matrix = np.array([[-40.0, -80.0], [-80.0, -40.0]], dtype=np.float32)
    
    # Scan: closer to Point 1
    scan = np.array([-45.0, -75.0], dtype=np.float32)
    
    coords, pts, dists = estimate_position_wknn(scan, fingerprint_matrix, ref_points, k=2, weighted=True)
    
    assert coords[0] < 15.0
    assert coords[1] < 15.0
    assert len(pts) == 2
    assert len(dists) == 2


def test_calculate_positioning_confidence():
    scan = [{"bssid": "AP1", "rssi": -45}]
    fingerprint_bssids = ["AP1", "AP2"]
    nearest_ref_points = np.array([[10.0, 10.0]])
    nearest_distances = np.array([5.0])
    
    conf = calculate_positioning_confidence(scan, fingerprint_bssids, nearest_ref_points, nearest_distances)
    assert 0.0 <= conf <= 1.0


def test_detect_and_handle_outlier():
    # Walking normal speed (e.g. 1.0 m/s)
    pos, is_outlier, mult = detect_and_handle_outlier(
        current_pos=(12.0, 10.0), previous_pos=(10.0, 10.0), dt=2.0, max_speed_mps=4.0
    )
    assert not is_outlier
    assert pos == (12.0, 10.0)
    assert mult == 1.0
    
    # Running impossible speed (e.g. 20.0 m/s)
    pos, is_outlier, mult = detect_and_handle_outlier(
        current_pos=(30.0, 10.0), previous_pos=(10.0, 10.0), dt=1.0, max_speed_mps=4.0
    )
    assert is_outlier
    # Clamped to maximum 4.0 meters away in that direction
    assert pos == (14.0, 10.0)
    assert mult == 0.5


def test_kalman_filter():
    kf = KalmanFilter2D()
    mean, cov = kf.initialize_state(10.0, 10.0)
    
    # Process scan observation 1 second later
    new_mean, new_cov = kf.predict_and_update(mean, cov, np.array([12.0, 10.5]), dt=1.0)
    
    # Coords should be smoothed towards measurement
    assert abs(new_mean[0] - 11.0) < 2.0
    assert abs(new_mean[1] - 10.25) < 1.0
    
    # Covariance should remain positive definite
    assert np.all(np.diag(new_cov) > 0)
    # Filter state should move towards measurement
    assert 10.0 < new_mean[0] < 12.0
    assert 10.0 < new_mean[1] < 10.5


def test_ema_filter():
    ema = ExponentialMovingAverage(alpha=0.40)
    smoothed = ema.smooth((20.0, 20.0), (10.0, 10.0))
    # 0.40 * 20 + 0.60 * 10 = 8 + 6 = 14
    assert smoothed == (14.0, 14.0)


def test_corridor_routing():
    from app.positioning.routing import build_corridor_graph, find_nearest_corridor_node
    # Test building graph
    graph = build_corridor_graph()
    assert len(graph) > 0
    
    # Test snap nearest node
    start = (15.0, 15.0, 1)
    nearest = find_nearest_corridor_node(start, graph)
    # 15.0 is closer to 13.5 than 28.0
    # 15.0 is closer to 9.0 (dist 6.0) or 39.0 (dist 24.0)
    # So it should snap to left vertical corridor x=13.5, y=15.0
    assert nearest[0] == 13.5
    assert nearest[1] == 15.0
    assert nearest[2] == 1


def test_calculate_dijkstra_path():
    from app.positioning.routing import calculate_dijkstra_path
    from uuid import uuid4
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.database.session import Base
    
    # Create a quick dummy DB session and schema
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    
    h_id = uuid4()
    path, dist = calculate_dijkstra_path(db=db, hospital_id=h_id, start=(15.0, 10.0, 1), end=(40.0, 10.0, 1))
    
    assert len(path) >= 2
    assert path[0] == (15.0, 10.0, 1)
    assert path[-1] == (40.0, 10.0, 1)
    
    # Check intermediate snapped nodes follow the corridors
    for pt in path[1:-1]:
        assert pt[2] == 1
        on_vertical = pt[0] in [13.5, 28.0, 36.5, 45.5]
        on_horizontal = pt[1] in [9.0, 39.0]
        assert on_vertical or on_horizontal


def test_parul_corridor_routing():
    from app.positioning.routing import build_parul_corridor_graph, calculate_dijkstra_path
    from app.database.models import Hospital
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.database.session import Base
    
    # Create DB and add a hospital with "Parul" in name
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    
    hosp = Hospital(name="Parul University Atal Bhawan A1")
    db.add(hosp)
    db.commit()
    db.refresh(hosp)
    
    # Test pathfinding on Floor 4 of Parul Hostel
    # Updated corridor layout: vertical x=[13.5, 45.5], horizontal y=[9.0, 39.0]
    path, dist = calculate_dijkstra_path(db=db, hospital_id=hosp.id, start=(15.0, 12.0, 4), end=(40.0, 12.0, 4))
    
    assert len(path) >= 2
    assert path[0] == (15.0, 12.0, 4)
    assert path[-1] == (40.0, 12.0, 4)
    
    for pt in path[1:-1]:
        assert pt[2] == 4
        # Intermediate points must lie on Parul corridor rectangle
        # Updated coordinates: vertical x=13.5 or 45.5, horizontal y=9.0 or 39.0
        on_vertical = round(pt[0], 1) in [13.5, 45.5]
        on_horizontal = round(pt[1], 1) in [9.0, 39.0]
        assert on_vertical or on_horizontal, (
            f"Point {pt} is not on Parul corridor "
            f"(vertical x=[13.5,45.5] or horizontal y=[9.0,39.0])"
        )


def test_project_point_to_segment():
    from app.positioning.routing import project_point_to_segment
    # Point exactly on segment
    p = (13.5, 15.0)
    a = (13.5, 9.0)
    b = (13.5, 39.0)
    assert project_point_to_segment(p, a, b) == (13.5, 15.0)
    
    # Point off segment, projects to middle
    p = (14.5, 15.0)
    assert project_point_to_segment(p, a, b) == (13.5, 15.0)
    
    # Point beyond segment endpoints, projects to closest endpoint
    p = (13.5, 5.0)
    assert project_point_to_segment(p, a, b) == (13.5, 9.0)
    
    # Horizontal segment
    p = (20.0, 10.0)
    a = (13.5, 9.0)
    b = (45.5, 9.0)
    assert project_point_to_segment(p, a, b) == (20.0, 9.0)


def test_same_segment_routing():
    from app.positioning.routing import calculate_dijkstra_path
    from app.database.models import Hospital
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.database.session import Base
    
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    
    hosp = Hospital(name="Parul University Atal Bhawan A1")
    db.add(hosp)
    db.commit()
    db.refresh(hosp)
    
    # Start and end on same segment: x=13.5, y=10.0 to y=15.0
    path, dist = calculate_dijkstra_path(db=db, hospital_id=hosp.id, start=(13.5, 10.0, 1), end=(13.5, 15.0, 1))
    
    # Direct path returned
    assert len(path) == 2
    assert path[0] == (13.5, 10.0, 1)
    assert path[1] == (13.5, 15.0, 1)
    assert dist == 5.0


@pytest.mark.asyncio
async def test_stale_location_handling():
    from app.services.positioning_service import PositioningService
    from app.schemas.positioning import WifiScanRequest
    from app.database.models import Hospital
    from app.cache.redis import RedisManager
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from app.database.session import Base
    from uuid import uuid4
    
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    
    hosp = Hospital(name="Test Hospital")
    db.add(hosp)
    db.commit()
    db.refresh(hosp)
    
    # Pre-seed a location history state in Redis
    device_id = "TEST_DEVICE_1"
    state = {
        "last_smoothed_x": 13.5,
        "last_smoothed_y": 15.0,
        "last_floor": 1,
        "last_timestamp": datetime.now(timezone.utc).isoformat()
    }
    RedisManager.set_device_state(str(hosp.id), device_id, state)
    
    # Send empty scan (no WiFi measurements)
    scan = WifiScanRequest(
        device_id=device_id,
        hospital_id=hosp.id,
        timestamp=datetime.now(timezone.utc),
        wifi=[],
        mode="REAL_TRACKING"
    )
    
    # Process scan, should fall back to last known position
    response = await PositioningService.process_wifi_scan(db=db, scan=scan)
    assert response.status == "LOCATING"
    assert response.position is not None
    assert response.position.x == 13.5
    assert response.position.y == 15.0


