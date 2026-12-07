from typing import List, Optional
from pydantic import BaseModel

class BLEBeaconScan(BaseModel):
    uuid: str
    major: int
    minor: int
    rssi: int
    tx_power: int = -59
    distance_m: Optional[float] = None

class BLEBeaconAnchor(BaseModel):
    uuid: str
    major: int
    minor: int
    x_m: float
    y_m: float
    floor: int

class BLENavigationResult(BaseModel):
    x_m: float
    y_m: float
    floor: int
    confidence: float
    beacons_detected: int
    algorithm: str = "ble_trilateration"

class BLEBeaconInterface:
    """
    BLE Localization Interface Layer.
    Prepares abstraction for iBeacon / Eddystone scanning without hardware dependencies.
    """
    def __init__(self):
        pass

    def estimate_distance(self, rssi: int, tx_power: int = -59) -> float:
        if rssi == 0:
            return -1.0
        ratio = rssi * 1.0 / tx_power
        if ratio < 1.0:
            return ratio ** 10
        else:
            return (0.89976) * (ratio ** 7.7095) + 0.111

    def compute_ble_position(
        self,
        scans: List[BLEBeaconScan],
        registered_beacons: List[BLEBeaconAnchor]
    ) -> Optional[BLENavigationResult]:
        if not scans or not registered_beacons:
            return None

        anchor_map = {(b.uuid.upper(), b.major, b.minor): b for b in registered_beacons}
        weighted_x = 0.0
        weighted_y = 0.0
        total_w = 0.0
        detected_count = 0
        floor = 0

        for scan in scans:
            key = (scan.uuid.upper(), scan.major, scan.minor)
            if key in anchor_map:
                anchor = anchor_map[key]
                dist = scan.distance_m or self.estimate_distance(scan.rssi, scan.tx_power)
                w = 1.0 / (dist + 0.5)
                weighted_x += anchor.x_m * w
                weighted_y += anchor.y_m * w
                total_w += w
                detected_count += 1
                floor = anchor.floor

        if total_w == 0.0:
            return None

        return BLENavigationResult(
            x_m=round(weighted_x / total_w, 3),
            y_m=round(weighted_y / total_w, 3),
            floor=floor,
            confidence=min(0.98, 0.4 + (detected_count * 0.15)),
            beacons_detected=detected_count
        )
