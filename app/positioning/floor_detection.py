from typing import List, Dict, Any, Tuple, Optional
from uuid import UUID
import numpy as np
from app.core.logging import logger
from app.core.config import settings

def calculate_fingerprint_similarity(
    scan_dict: Dict[str, int], 
    fp_wifi: Dict[str, int]
) -> float:
    """
    Computes a similarity score between a scan and a fingerprint.
    Score = N_overlap / (1.0 + mean_absolute_difference)
    Returns 0.0 if there are no matching APs.
    """
    overlap = []
    diffs = []
    
    for bssid, scan_rssi in scan_dict.items():
        if bssid in fp_wifi:
            overlap.append(bssid)
            diffs.append(abs(scan_rssi - fp_wifi[bssid]))
            
    if not overlap:
        return 0.0
        
    mean_diff = float(np.mean(diffs))
    score = len(overlap) / (1.0 + mean_diff)
    return score


def estimate_floor_raw(
    preprocessed_scan: List[Dict[str, Any]],
    all_fingerprints: List[Dict[str, Any]],
    top_n: int = 3
) -> Tuple[int, float]:
    """
    Estimates the floor based on fingerprint similarities.
    Returns:
        raw_floor: the floor with the highest similarity score
        confidence: confidence of the floor estimation [0.0, 1.0]
    """
    if not all_fingerprints:
        return 0, 0.0

    scan_dict = {meas["bssid"]: meas["rssi"] for meas in preprocessed_scan}
    
    # Calculate similarity for each fingerprint
    scores_by_floor: Dict[int, List[float]] = {}
    
    for fp in all_fingerprints:
        floor = fp["floor"]
        sim = calculate_fingerprint_similarity(scan_dict, fp["wifi"])
        if sim > 0:
            if floor not in scores_by_floor:
                scores_by_floor[floor] = []
            scores_by_floor[floor].append(sim)
            
    if not scores_by_floor:
        # Fallback if no matching APs exist anywhere: choose floor with most fingerprints
        floors = [fp["floor"] for fp in all_fingerprints]
        most_common_floor = max(set(floors), key=floors.count)
        return most_common_floor, 0.0

    # Calculate average of top_n similarities for each floor
    floor_scores: Dict[int, float] = {}
    for floor, scores in scores_by_floor.items():
        sorted_scores = sorted(scores, reverse=True)
        top_scores = sorted_scores[:top_n]
        floor_scores[floor] = float(np.mean(top_scores))

    if not floor_scores:
        return 0, 0.0

    # Determine floor with highest score
    best_floor = max(floor_scores, key=floor_scores.get) # type: ignore
    best_score = floor_scores[best_floor]
    
    # Floor confidence = best_score / sum(all_scores)
    sum_scores = sum(floor_scores.values())
    confidence = (best_score / sum_scores) if sum_scores > 0 else 0.0
    
    return best_floor, confidence


def apply_floor_hysteresis(
    raw_floor: int,
    previous_floor: Optional[int],
    consecutive_count: int,
    stability_threshold: int = None
) -> Tuple[int, int]:
    """
    Applies hysteresis to prevent rapid floor switching.
    If raw_floor matches previous_floor, consecutive_count resets or remains at maximum.
    If raw_floor differs, consecutive_count increments. If it reaches stability_threshold,
    we switch the floor and reset consecutive_count.
    
    Returns:
        smoothed_floor: the resulting floor after hysteresis
        updated_consecutive_count: the updated count of consecutive raw floor changes
    """
    if stability_threshold is None:
        stability_threshold = settings.FLOOR_HYSTERESIS_STABILITY_COUNT

    # If this is the first scan, initialize state
    if previous_floor is None:
        return raw_floor, 0

    # If raw floor matches previous, we are stable on previous
    if raw_floor == previous_floor:
        return previous_floor, 0

    # If raw floor is different, increment consecutive count
    updated_count = consecutive_count + 1
    
    if updated_count >= stability_threshold:
        # Change floor!
        logger.info(f"Hysteresis threshold reached ({updated_count}/{stability_threshold}). Switching floor from {previous_floor} to {raw_floor}")
        return raw_floor, 0
    else:
        # Keep previous floor for now
        return previous_floor, updated_count
