from typing import Tuple, List
import numpy as np
from app.positioning.distance_metrics import calculate_distances
from app.core.logging import logger

def estimate_position_wknn(
    scan_vector: np.ndarray,
    fingerprint_matrix: np.ndarray,
    ref_points: np.ndarray,
    k: int = 3,
    metric: str = "euclidean",
    weighted: bool = True,
    epsilon: float = 1e-5
) -> Tuple[Tuple[float, float], np.ndarray, np.ndarray]:
    """
    Estimates the user's 2D position (x, y) using KNN or Weighted KNN.
    
    Arguments:
        scan_vector: aligned RSSI scan vector (N_bssids,)
        fingerprint_matrix: floor RSSI fingerprint matrix (N_fingerprints, N_bssids)
        ref_points: physical locations of fingerprints (N_fingerprints, 2)
        k: number of nearest neighbors
        metric: "euclidean" or "manhattan"
        weighted: True for WKNN, False for standard KNN
        epsilon: small value to prevent division by zero
        
    Returns:
        estimated_coords: Tuple[float, float] representing (x, y)
        nearest_ref_points: NumPy array of shape (k, 2)
        nearest_distances: NumPy array of shape (k,)
    """
    if fingerprint_matrix.shape[0] == 0:
        raise ValueError("Fingerprint matrix is empty. Cannot estimate position.")

    # Bound k to available fingerprints
    k = min(k, fingerprint_matrix.shape[0])
    if k <= 0:
        raise ValueError("k must be greater than 0")

    # 1. Compute distances in signal space
    distances = calculate_distances(scan_vector, fingerprint_matrix, metric)
    
    # 2. Get indices of K nearest neighbors (sort distances ascending)
    nearest_indices = np.argsort(distances)[:k]
    
    nearest_distances = distances[nearest_indices]
    nearest_ref_points = ref_points[nearest_indices]
    
    # Check if we have an exact match (distance = 0)
    if nearest_distances[0] < epsilon:
        # Perfect match, return the exact coordinate of the closest fingerprint
        exact_x, exact_y = float(nearest_ref_points[0][0]), float(nearest_ref_points[0][1])
        return (exact_x, exact_y), nearest_ref_points, nearest_distances

    # 3. Calculate weights
    if weighted:
        # Inverse squared distance weighting for high precision: weight = 1 / (distance + epsilon)^2
        weights = 1.0 / ((nearest_distances + epsilon) ** 2)
    else:
        # Standard KNN - equal weights
        weights = np.ones(k, dtype=np.float32) / k

    # Normalize weights to sum to 1.0
    sum_weights = np.sum(weights)
    if sum_weights < epsilon:
        # In case all weights are somehow zero
        weights = np.ones(k, dtype=np.float32) / k
        sum_weights = 1.0
        
    normalized_weights = weights / sum_weights
    
    # 4. Compute weighted coordinate centroid
    # ref_points: (k, 2) * normalized_weights: (k, 1) -> sum along rows
    estimated_pos = np.sum(nearest_ref_points * normalized_weights.reshape(-1, 1), axis=0)
    
    return (float(estimated_pos[0]), float(estimated_pos[1])), nearest_ref_points, nearest_distances
