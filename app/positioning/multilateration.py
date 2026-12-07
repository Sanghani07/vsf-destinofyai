import numpy as np
from typing import List, Tuple, Dict, Any, Optional
from scipy.optimize import minimize
from app.core.logging import logger

def rssi_to_distance(
    rssi: float, 
    tx_power_at_1m: float = -45.0, 
    path_loss_exponent: float = 2.7
) -> float:
    """
    Estimates distance in meters from RSSI using calibrated log-distance path loss model:
    RSSI = A - 10 * n * log10(d) => d = 10 ** ((A - RSSI) / (10 * n))
    """
    if rssi >= 0:
        return 0.5
    exponent = (tx_power_at_1m - float(rssi)) / (10.0 * path_loss_exponent)
    dist = 10.0 ** exponent
    return float(np.clip(dist, 0.5, 60.0))

def calculate_weighted_centroid(
    ap_positions: List[Tuple[float, float]], 
    distances: List[float]
) -> Tuple[float, float]:
    """Calculates weighted centroid where weights are inverse distance squared."""
    weights = [1.0 / (max(0.5, d) ** 2) for d in distances]
    total_w = sum(weights)
    if total_w <= 0:
        return ap_positions[0]
    
    x = sum(p[0] * w for p, w in zip(ap_positions, weights)) / total_w
    y = sum(p[1] * w for p, w in zip(ap_positions, weights)) / total_w
    return float(x), float(y)

def calculate_multilateration(
    ap_positions: List[Tuple[float, float]], 
    distances: List[float],
    weights: Optional[List[float]] = None
) -> Tuple[float, float]:
    """
    Estimates 2D coordinates (x, y) using Non-Linear Weighted Multilateration.
    Minimizes sum(w_i * (sqrt((x - x_i)^2 + (y - y_i)^2) - d_i)^2).
    """
    n_aps = len(ap_positions)
    if n_aps == 0:
        return (0.0, 0.0)
    if n_aps == 1:
        return ap_positions[0]
    if n_aps == 2 or n_aps < 3:
        return calculate_weighted_centroid(ap_positions, distances)

    pts = np.array(ap_positions, dtype=np.float64)
    dists = np.array(distances, dtype=np.float64)
    
    if weights is None:
        w = 1.0 / np.square(np.maximum(0.5, dists))
    else:
        w = np.array(weights, dtype=np.float64)
    
    w = w / np.sum(w)

    # Initial guess: weighted centroid
    init_x = np.sum(pts[:, 0] * w)
    init_y = np.sum(pts[:, 1] * w)
    initial_guess = np.array([init_x, init_y])

    def loss_function(coord: np.ndarray) -> float:
        dx = pts[:, 0] - coord[0]
        dy = pts[:, 1] - coord[1]
        calc_dists = np.sqrt(dx*dx + dy*dy)
        errors = calc_dists - dists
        return float(np.sum(w * (errors ** 2)))

    try:
        res = minimize(loss_function, initial_guess, method='L-BFGS-B')
        if res.success:
            return float(res.x[0]), float(res.x[1])
    except Exception as e:
        logger.warning(f"Multilateration optimization error: {e}. Falling back to weighted centroid.")
    
    return calculate_weighted_centroid(ap_positions, distances)
