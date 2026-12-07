import pytest
import numpy as np
from app.positioning.multilateration import rssi_to_distance, calculate_multilateration
from app.positioning.map_matching import match_position_to_map, is_point_in_polygon
from app.positioning.ip_geolocation import coarse_ip_check

def test_rssi_to_distance():
    # Strong signal should be small distance
    d_close = rssi_to_distance(-45, tx_power_at_1m=-45.0, path_loss_exponent=2.7)
    assert d_close == 0.5 or abs(d_close - 1.0) < 0.1

    # Weaker signal should be larger distance
    d_far = rssi_to_distance(-75, tx_power_at_1m=-45.0, path_loss_exponent=2.7)
    assert d_far > d_close

def test_multilateration():
    # Known AP positions
    ap_positions = [(0.0, 0.0), (20.0, 0.0), (10.0, 20.0)]
    
    # Target at (10.0, 5.0)
    target = (10.0, 5.0)
    distances = [
        float(np.sqrt((target[0]-p[0])**2 + (target[1]-p[1])**2))
        for p in ap_positions
    ]
    
    est_x, est_y = calculate_multilateration(ap_positions, distances)
    assert abs(est_x - target[0]) < 1.0
    assert abs(est_y - target[1]) < 1.0

def test_map_matching():
    match = match_position_to_map(
        x=18.4,
        y=12.8,
        floor=1,
        building_name="Destinofy Campus",
        confidence=0.84,
        matched_aps_count=4,
        locations_list=[
            {"id": "loc1", "name": "Room 104", "x": 18.0, "y": 12.0},
            {"id": "loc2", "name": "Cardiology", "x": 35.0, "y": 30.0}
        ]
    )
    
    assert match["building"] == "Destinofy Campus"
    assert match["floor"] == 1
    assert match["nearestRoom"] == "Room 104"
    assert match["confidenceLevel"] == "HIGH"
    assert "Room 104" in match["statusMessage"]

def test_ip_geolocation_rule_6():
    res = coarse_ip_check("203.0.113.195")
    assert res["valid_coarse"] is True
    # Ensures rule #6 is obeyed: IP address is NEVER used for indoor room distance
    assert res["is_indoor_usable"] is False
