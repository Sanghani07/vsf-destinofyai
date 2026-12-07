import math
from typing import List, Dict, Optional, Tuple
from pydantic import BaseModel

class WifiMeasurement(BaseModel):
    bssid: str
    rssi: int
    frequency_mhz: Optional[int] = None
    rtt_distance_m: Optional[float] = None

class FingerprintRecord(BaseModel):
    fingerprint_id: str
    floor: int
    x_m: float
    y_m: float
    bssid_rssi_map: Dict[str, int]

class WifiPositionResult(BaseModel):
    x_m: float
    y_m: float
    floor: int
    confidence: float
    matched_aps_count: int
    algorithm: str

class WifiFingerprintEngine:
    """
    Wi-Fi Localization Abstraction Layer.
    Independent of browser limitations. Designed for native mobile SDK integration.
    Supports WKNN Fingerprint Matching, Path-Loss Triangulation, and Signal Smoothing.
    """
    def __init__(self, n_exponent: float = 2.8, tx_power_1m: int = -45):
        self.n_exponent = n_exponent
        self.tx_power_1m = tx_power_1m

    def rssi_to_distance_m(self, rssi: int) -> float:
        """Converts RSSI to distance in meters using Log-Distance Path Loss Model."""
        if rssi >= self.tx_power_1m:
            return 0.8
        ratio = (self.tx_power_1m - rssi) / (10.0 * self.n_exponent)
        return math.pow(10.0, ratio)

    def match_fingerprint(
        self,
        scans: List[WifiMeasurement],
        database_fingerprints: List[FingerprintRecord],
        k_neighbors: int = 3
    ) -> Optional[WifiPositionResult]:
        """Weighted K-Nearest Neighbors (WKNN) fingerprint matching."""
        if not scans or not database_fingerprints:
            return None

        scan_map = {s.bssid.upper(): s.rssi for s in scans}
        scored_fps: List[Tuple[float, FingerprintRecord]] = []

        for fp in database_fingerprints:
            dist_sq = 0.0
            matched_count = 0
            for bssid, rssi_val in fp.bssid_rssi_map.items():
                b_upper = bssid.upper()
                if b_upper in scan_map:
                    diff = scan_map[b_upper] - rssi_val
                    dist_sq += diff * diff
                    matched_count += 1
                else:
                    dist_sq += 100.0  # Penalty for missing BSSID

            if matched_count > 0:
                euclidean_dist = math.sqrt(dist_sq)
                scored_fps.append((euclidean_dist, fp))

        if not scored_fps:
            return None

        # Sort by smallest euclidean distance in signal space
        scored_fps.sort(key=lambda item: item[0])
        top_k = scored_fps[:k_neighbors]

        total_weight = 0.0
        weighted_x = 0.0
        weighted_y = 0.0
        target_floor = top_k[0][1].floor

        for dist, fp in top_k:
            weight = 1.0 / (dist + 0.001)
            weighted_x += fp.x_m * weight
            weighted_y += fp.y_m * weight
            total_weight += weight

        final_x = weighted_x / total_weight
        final_y = weighted_y / total_weight
        confidence = min(0.95, max(0.4, 1.0 - (top_k[0][0] / 100.0)))

        return WifiPositionResult(
            x_m=round(final_x, 3),
            y_m=round(final_y, 3),
            floor=target_floor,
            confidence=round(confidence, 2),
            matched_aps_count=len(scan_map),
            algorithm="wifi_wknn_fingerprint"
        )
