import numpy as np
from typing import List, Dict, Any, Tuple
from app.core.config import settings
from app.core.logging import logger

def calculate_positioning_confidence(
    preprocessed_scan: List[Dict[str, Any]],
    fingerprint_bssids: List[str],
    nearest_ref_points: np.ndarray,
    nearest_distances: np.ndarray,
    metric: str = "euclidean",
    sigma_sig: float = 12.0,      # scaling factor for RSSI difference (dB)
    sigma_agree: float = 15.0,    # scaling factor for spatial spread (meters)
    w_ap: float = 0.3,
    w_sig: float = 0.4,
    w_agree: float = 0.3
) -> float:
    """
    Computes a location estimation confidence score between 0.0 and 1.0.
    
    Factors considered:
    1. AP Match Ratio (fraction of scan APs present in the fingerprint database).
    2. Signal space similarity (how close the closest neighbor is in signal space).
    3. Neighbor spatial agreement (how tightly clustered the K nearest neighbors are physically).
    """
    if not preprocessed_scan or nearest_distances.size == 0:
        return 0.0

    # 1. AP Match Ratio (C_ap)
    scan_bssids = {meas["bssid"] for meas in preprocessed_scan}
    fp_bssid_set = set(fingerprint_bssids)
    
    matching_bssids = scan_bssids.intersection(fp_bssid_set)
    N_scan = len(scan_bssids)
    N_match = len(matching_bssids)
    
    C_ap = N_match / N_scan if N_scan > 0 else 0.0

    # 2. Signal Space Closeness (C_sig)
    # Estimate the mean absolute difference in RSSI per matching AP.
    # nearest_distances contains the distances of K nearest neighbors in signal space.
    # Let's take the closest distance.
    closest_distance = nearest_distances[0]
    
    # Normalize distance by the number of matching APs to get average diff per AP
    if N_match > 0:
        if metric.lower() == "manhattan":
            mean_diff = closest_distance / N_match
        else:
            # For Euclidean: distance is sqrt(sum(diff^2)).
            # An approximation for average diff is distance / sqrt(N_match)
            mean_diff = closest_distance / np.sqrt(N_match)
    else:
        mean_diff = 100.0  # Maximum possible difference

    C_sig = float(np.exp(-mean_diff / sigma_sig))

    # 3. Neighbor Spatial Agreement (C_agree)
    # Calculate the physical spread (std dev) of the K nearest neighbors
    if nearest_ref_points.shape[0] > 1:
        mean_pt = np.mean(nearest_ref_points, axis=0)
        # Calculate standard deviation distance from mean
        sq_diffs = np.sum((nearest_ref_points - mean_pt) ** 2, axis=1)
        spatial_std = float(np.sqrt(np.mean(sq_diffs)))
        C_agree = float(np.exp(-spatial_std / sigma_agree))
    else:
        # If K = 1, we only have one neighbor, agreement is 1.0
        C_agree = 1.0

    # Combined Confidence Score
    confidence = (w_ap * C_ap) + (w_sig * C_sig) + (w_agree * C_agree)
    
    # Cap between 0.0 and 1.0
    confidence = float(np.clip(confidence, 0.0, 1.0))
    
    logger.debug(
        f"Confidence breakdown - AP Match: {C_ap:.2f}, Signal Closeness: {C_sig:.2f}, "
        f"Spatial Agreement: {C_agree:.2f}, Combined: {confidence:.2f}"
    )
    
    return confidence
