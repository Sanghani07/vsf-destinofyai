import numpy as np

def calculate_distances(
    scan_vector: np.ndarray, 
    fingerprint_matrix: np.ndarray, 
    metric: str = "euclidean"
) -> np.ndarray:
    """
    Calculate the physical RMS RSSI distance (dBm error per active AP) 
    from the scan_vector to each row of fingerprint_matrix.
    
    Arguments:
        scan_vector: 1D NumPy array of shape (N_bssids,)
        fingerprint_matrix: 2D NumPy array of shape (N_fingerprints, N_bssids)
        metric: "euclidean" or "manhattan"
        
    Returns:
        1D NumPy array of shape (N_fingerprints,) representing distances.
    """
    if fingerprint_matrix.size == 0:
        return np.empty((0,))

    scan_2d = scan_vector.reshape(1, -1)
    active_mask = (fingerprint_matrix > -99.5) | (scan_2d > -99.5)
    
    # Missing AP threshold (-95 dBm noise floor for missing signals)
    scan_replaced = np.where(scan_2d <= -99.5, -95.0, scan_2d)
    fp_replaced = np.where(fingerprint_matrix <= -99.5, -95.0, fingerprint_matrix)
    
    if metric.lower() == "manhattan":
        active_diff = np.abs(fp_replaced - scan_replaced)
        active_diff = np.where(active_mask, active_diff, 0.0)
        active_counts = np.maximum(1.0, active_mask.sum(axis=1))
        return np.sum(active_diff, axis=1) / active_counts
    else:  # Default to RMS RSSI error (Euclidean)
        active_diff_sq = (fp_replaced - scan_replaced) ** 2
        active_diff_sq = np.where(active_mask, active_diff_sq, 0.0)
        active_counts = np.maximum(1.0, active_mask.sum(axis=1))
        return np.sqrt(np.sum(active_diff_sq, axis=1) / active_counts)
