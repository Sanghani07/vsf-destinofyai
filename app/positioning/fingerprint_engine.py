from typing import Tuple, List, Dict, Any, Optional
import numpy as np
from app.positioning.wknn import estimate_position_wknn
from app.positioning.preprocessing import align_scan_to_fingerprint_bssids
from app.positioning.mlp_model import mlp_positioner
from app.core.logging import logger


class FingerprintEngine:

    @staticmethod
    def position_wknn(
        preprocessed_scan: List[Dict[str, Any]],
        fingerprint_data: Dict[str, Any],
        k: int = 3,
        metric: str = "euclidean",
        weighted: bool = True,
        default_missing_rssi: int = -100
    ) -> Tuple[Tuple[float, float], np.ndarray, np.ndarray]:
        """
        Calculates position on a specific floor using WKNN (fallback / standalone).
        """
        ref_points  = fingerprint_data["ref_points"]
        bssid_list  = fingerprint_data["bssid_list"]
        rssi_matrix = fingerprint_data["rssi_matrix"]

        if len(bssid_list) == 0 or ref_points.shape[0] == 0:
            raise ValueError("No fingerprints available to execute positioning")

        scan_vector = align_scan_to_fingerprint_bssids(
            preprocessed_scan, bssid_list, default_missing_rssi
        )

        coords, nearest_pts, distances = estimate_position_wknn(
            scan_vector=scan_vector,
            fingerprint_matrix=rssi_matrix,
            ref_points=ref_points,
            k=k,
            metric=metric,
            weighted=weighted
        )
        return coords, nearest_pts, distances

    @staticmethod
    def position_mlp_with_wknn_fallback(
        hospital_id: str,
        floor: int,
        preprocessed_scan: List[Dict[str, Any]],
        fingerprint_data: Dict[str, Any],
        k: int = 3,
        metric: str = "euclidean",
        default_missing_rssi: int = -100
    ) -> Tuple[Tuple[float, float], np.ndarray, np.ndarray, str]:
        """
        Primary positioning method.
        1. Aligns scan to BSSID list.
        2. Tries MLP Neural Network prediction (trained on fingerprint database).
        3. Falls back to WKNN if MLP is not trained yet.
        4. Auto-trains MLP lazily on the first WKNN call for this floor.
        Returns: (coords, nearest_ref_points, distances, algorithm_used)
        """
        ref_points  = fingerprint_data["ref_points"]
        bssid_list  = fingerprint_data["bssid_list"]
        rssi_matrix = fingerprint_data["rssi_matrix"]

        if len(bssid_list) == 0 or ref_points.shape[0] == 0:
            raise ValueError("No fingerprints available to execute positioning")

        scan_vector = align_scan_to_fingerprint_bssids(
            preprocessed_scan, bssid_list, default_missing_rssi
        )

        # ---- Try MLP first -----------------------------------------------
        if not mlp_positioner.is_trained(hospital_id, floor):
            # Lazy-train on this floor's fingerprint data
            logger.info(
                f"MLP not trained for hospital={hospital_id} floor={floor}. "
                f"Training now on {rssi_matrix.shape[0]} samples..."
            )
            mlp_positioner.train(
                hospital_id=str(hospital_id),
                floor=floor,
                rssi_matrix=rssi_matrix,
                ref_points=ref_points,    # shape (N, 2) — multi-output
            )

        mlp_pred: Optional[Tuple[float, float]] = mlp_positioner.predict(
            hospital_id=str(hospital_id),
            floor=floor,
            scan_vector=scan_vector,
        )

        if mlp_pred is not None:
            # MLP succeeded — still compute WKNN for nearest_pts / distances (used by confidence)
            _, nearest_pts, distances = estimate_position_wknn(
                scan_vector=scan_vector,
                fingerprint_matrix=rssi_matrix,
                ref_points=ref_points,
                k=k,
                metric=metric,
                weighted=True,
            )
            return mlp_pred, nearest_pts, distances, "MLP"

        # ---- Fallback: WKNN -----------------------------------------------
        logger.warning(
            f"MLP prediction unavailable for hospital={hospital_id} floor={floor}. Using WKNN."
        )
        coords, nearest_pts, distances = estimate_position_wknn(
            scan_vector=scan_vector,
            fingerprint_matrix=rssi_matrix,
            ref_points=ref_points,
            k=k,
            metric=metric,
            weighted=True,
        )
        return coords, nearest_pts, distances, "WKNN"
