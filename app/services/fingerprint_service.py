from typing import Dict, List, Tuple, Any, Optional
from uuid import UUID
import numpy as np
from sqlalchemy.orm import Session
from app.database.models import Fingerprint, FingerprintMeasurement
from app.core.logging import logger
from app.core.config import settings

class FingerprintService:
    # Memory cache: hospital_id -> floor -> cache_dict
    _cache: Dict[UUID, Dict[int, Dict[str, Any]]] = {}
    
    # Floor detection cache: hospital_id -> list of all fingerprints with their measurements
    # Used for fast global floor matching across the whole hospital
    _floor_cache: Dict[UUID, List[Dict[str, Any]]] = {}

    @classmethod
    def invalidate_cache(cls, hospital_id: UUID) -> None:
        """Invalidate all cached data for a hospital."""
        logger.info(f"Invalidating fingerprint cache for hospital {hospital_id}")
        cls._cache.pop(hospital_id, None)
        cls._floor_cache.pop(hospital_id, None)

    @classmethod
    def get_fingerprints_for_floor(
        cls, db: Session, hospital_id: UUID, floor: int, aggregation_method: str = "median"
    ) -> Dict[str, Any]:
        """
        Retrieves (and caches if missing) aggregated fingerprint matrix for a floor.
        Returns:
            dict containing:
                'ref_points': np.ndarray of shape (N_points, 2) with [x, y] coordinates
                'bssid_list': list of unique BSSIDs present on this floor
                'rssi_matrix': np.ndarray of shape (N_points, N_bssids) containing aggregated RSSI values
        """
        if hospital_id in cls._cache and floor in cls._cache[hospital_id]:
            return cls._cache[hospital_id][floor]

        logger.info(f"Building fingerprint matrix for hospital {hospital_id}, floor {floor}")
        
        # Query fingerprints for this hospital/floor
        fps = db.query(Fingerprint).filter(
            Fingerprint.hospital_id == hospital_id,
            Fingerprint.floor == floor
        ).all()

        if not fps:
            empty_cache = {
                "ref_points": np.empty((0, 2)),
                "bssid_list": [],
                "bssid_to_index": {},
                "rssi_matrix": np.empty((0, 0))
            }
            if hospital_id not in cls._cache:
                cls._cache[hospital_id] = {}
            cls._cache[hospital_id][floor] = empty_cache
            return empty_cache

        # Group measurements by physical coordinate (x, y)
        coord_groups: Dict[Tuple[float, float], Dict[str, List[int]]] = {}
        unique_bssids = set()

        for fp in fps:
            coord = (fp.x, fp.y)
            if coord not in coord_groups:
                coord_groups[coord] = {}
            
            for meas in fp.measurements:
                bssid = meas.bssid.upper()
                unique_bssids.add(bssid)
                if bssid not in coord_groups[coord]:
                    coord_groups[coord][bssid] = []
                coord_groups[coord][bssid].append(meas.rssi)

        bssid_list = sorted(list(unique_bssids))
        bssid_to_index = {bssid: idx for idx, bssid in enumerate(bssid_list)}
        
        ref_points = list(coord_groups.keys())
        N_points = len(ref_points)
        N_bssids = len(bssid_list)
        
        # Initialize matrix with default missing RSSI (e.g. -100)
        rssi_matrix = np.full((N_points, N_bssids), settings.DEFAULT_MISSING_RSSI, dtype=np.float32)

        for i, coord in enumerate(ref_points):
            bssid_measurements = coord_groups[coord]
            for bssid, rssi_list in bssid_measurements.items():
                col_idx = bssid_to_index[bssid]
                if aggregation_method == "mean":
                    rssi_matrix[i, col_idx] = np.mean(rssi_list)
                elif aggregation_method == "std":
                    # For custom requirements, but default to median or mean.
                    # We store standard deviation separately if needed, but represent signal as median.
                    rssi_matrix[i, col_idx] = np.median(rssi_list)
                else:  # Default to median
                    rssi_matrix[i, col_idx] = np.median(rssi_list)

        cache_entry = {
            "ref_points": np.array(ref_points, dtype=np.float32),
            "bssid_list": bssid_list,
            "bssid_to_index": bssid_to_index,
            "rssi_matrix": rssi_matrix
        }

        if hospital_id not in cls._cache:
            cls._cache[hospital_id] = {}
        cls._cache[hospital_id][floor] = cache_entry
        return cache_entry

    @classmethod
    def get_all_fingerprints_for_hospital(cls, db: Session, hospital_id: UUID) -> List[Dict[str, Any]]:
        """
        Retrieves (and caches if missing) a flattened list of all fingerprints with measurements.
        Used for hospital-wide floor detection.
        """
        if hospital_id in cls._floor_cache:
            return cls._floor_cache[hospital_id]

        logger.info(f"Building floor-detection fingerprint cache for hospital {hospital_id}")
        
        fps = db.query(Fingerprint).filter(Fingerprint.hospital_id == hospital_id).all()
        
        result = []
        for fp in fps:
            wifi_dict = {meas.bssid.upper(): meas.rssi for meas in fp.measurements}
            result.append({
                "id": fp.id,
                "floor": fp.floor,
                "x": fp.x,
                "y": fp.y,
                "wifi": wifi_dict
            })
            
        cls._floor_cache[hospital_id] = result
        return result
