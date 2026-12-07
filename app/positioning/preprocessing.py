import re
from typing import List, Dict, Any, Optional
import numpy as np
from app.core.config import settings
from app.core.logging import logger

def normalize_bssid(bssid: str) -> str:
    """Normalize BSSID to standard format: XX:XX:XX:XX:XX:XX (uppercase)."""
    cleaned = bssid.replace("-", ":").replace(".", ":").upper().strip()
    # Basic check for MAC structure
    parts = cleaned.split(":")
    if len(parts) != 6 or not all(len(p) <= 2 for p in parts):
        raise ValueError(f"Invalid BSSID format: {bssid}")
    # Reassemble with leading zeros if any part is 1 char
    normalized = ":".join(f"{int(p, 16):02X}" for p in parts)
    return normalized


def preprocess_scan(
    wifi_measurements: List[Dict[str, Any]], 
    min_rssi: int = -100, 
    max_rssi: int = -10
) -> List[Dict[str, Any]]:
    """
    Preprocess a raw Wi-Fi scan:
    1. Normalize BSSID values.
    2. Filter out impossible RSSI values outside [min_rssi, max_rssi].
    3. Remove duplicate AP observations (keeping the strongest RSSI).
    """
    seen: Dict[str, int] = {}
    
    for meas in wifi_measurements:
        bssid_raw = meas.get("bssid")
        rssi_raw = meas.get("rssi")
        
        if bssid_raw is None or rssi_raw is None:
            continue
            
        try:
            bssid = normalize_bssid(str(bssid_raw))
            rssi = int(rssi_raw)
        except (ValueError, TypeError) as e:
            logger.debug(f"Filtering out invalid scan entry: {meas}. Reason: {e}")
            continue

        # Reject impossible RSSI values
        if not (min_rssi <= rssi <= max_rssi):
            logger.debug(f"Rejecting impossible RSSI {rssi} for AP {bssid}")
            continue

        # Deduplicate - keep strongest RSSI
        if bssid not in seen or rssi > seen[bssid]:
            seen[bssid] = rssi

    return [{"bssid": bssid, "rssi": rssi} for bssid, rssi in seen.items()]


def align_scan_to_fingerprint_bssids(
    preprocessed_scan: List[Dict[str, Any]], 
    fingerprint_bssids: List[str], 
    default_missing_rssi: int = -100
) -> np.ndarray:
    """
    Aligns the current preprocessed scan with the BSSID layout of the floor's fingerprints.
    Returns a 1D NumPy array of RSSI values corresponding to fingerprint_bssids.
    """
    scan_dict = {meas["bssid"]: meas["rssi"] for meas in preprocessed_scan}
    
    aligned_rssi = []
    for bssid in fingerprint_bssids:
        # If the fingerprint BSSID is present in current scan, use scan RSSI.
        # Otherwise, fill with default_missing_rssi.
        rssi = scan_dict.get(bssid, default_missing_rssi)
        aligned_rssi.append(rssi)
        
    return np.array(aligned_rssi, dtype=np.float32)


def apply_rssi_normalization(
    rssi_vector: np.ndarray, 
    min_val: float = -100.0, 
    max_val: float = -10.0
) -> np.ndarray:
    """
    Linearly scales the RSSI vector to the range [0.0, 1.0].
    Formula: normalized = (rssi - min_val) / (max_val - min_val)
    Capped between 0.0 and 1.0.
    """
    normalized = (rssi_vector - min_val) / (max_val - min_val)
    return np.clip(normalized, 0.0, 1.0)


def mitigate_signal_spikes(
    current_scan_dict: Dict[str, int], 
    previous_scan_dict: Optional[Dict[str, int]], 
    max_delta: int = 25
) -> Dict[str, int]:
    """
    Detect and mitigate abnormal signal spikes compared to the previous scan for the same device.
    If a BSSID's RSSI changed by more than max_delta, cap the change to max_delta to avoid sudden jumps.
    """
    if not previous_scan_dict:
        return current_scan_dict

    mitigated = {}
    for bssid, current_rssi in current_scan_dict.items():
        if bssid in previous_scan_dict:
            prev_rssi = previous_scan_dict[bssid]
            delta = current_rssi - prev_rssi
            if abs(delta) > max_delta:
                # Cap the delta
                direction = 1 if delta > 0 else -1
                adjusted_rssi = prev_rssi + (direction * max_delta)
                logger.debug(f"Signal spike detected for AP {bssid}. Prev: {prev_rssi}, Current: {current_rssi}, Adjusted: {adjusted_rssi}")
                mitigated[bssid] = adjusted_rssi
            else:
                mitigated[bssid] = current_rssi
        else:
            # Newly detected AP or AP that reappeared - accept it but log
            mitigated[bssid] = current_rssi
            
    return mitigated
