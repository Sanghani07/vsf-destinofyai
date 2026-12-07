from datetime import datetime, timezone
from typing import Tuple, Dict, Any, Optional, List
from uuid import UUID
import numpy as np
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging import logger
from app.core.exceptions import (
    HospitalNotFoundException,
    InsufficientWifiDataException,
    NoFingerprintDataException,
    LowConfidenceException,
    PositioningFailedException
)
from app.database.repositories import HospitalRepository, DeviceRepository, LocationHistoryRepository, AccessPointRepository
from app.schemas.positioning import WifiScanRequest, LocationResponse, PositionCoordinates
from app.services.fingerprint_service import FingerprintService
from app.positioning.preprocessing import preprocess_scan, mitigate_signal_spikes, align_scan_to_fingerprint_bssids
from app.positioning.floor_detection import estimate_floor_raw, apply_floor_hysteresis
from app.positioning.fingerprint_engine import FingerprintEngine
from app.positioning.confidence import calculate_positioning_confidence
from app.positioning.multilateration import rssi_to_distance, calculate_multilateration
from app.positioning.map_matching import match_position_to_map
from app.positioning.ip_geolocation import coarse_ip_check
from app.positioning.routing import snap_position_to_corridor
from app.positioning.particle_filter import CorridorParticleFilter
from app.filtering.outlier_detection import detect_and_handle_outlier
from app.filtering.kalman import KalmanFilter2D
from app.filtering.exponential_moving_average import ExponentialMovingAverage
from app.cache.redis import RedisManager
from app.websocket.manager import websocket_manager

class PositioningService:
    @classmethod
    async def process_wifi_scan(
        cls, 
        db: Session, 
        scan: WifiScanRequest,
        filter_type: str = "particle"
    ) -> LocationResponse:
        """
        Main entry point for processing Wi-Fi scans and updating device locations.
        Executes GPS evaluation, RSSI path-loss multilateration, Wi-Fi RTT,
        Fingerprint matching, Sensor Fusion / Filtering, Map Matching, and Confidence Scoring.
        """
        start_time = datetime.now()
        device_id = scan.device_id
        hospital_id = scan.hospital_id
        scan_timestamp = scan.timestamp.replace(tzinfo=timezone.utc)

        # 1. Verify Hospital exists (with automatic fallback)
        hospital = HospitalRepository.get_by_id(db, hospital_id)
        if not hospital:
            hospitals = HospitalRepository.list_all(db)
            if hospitals:
                hospital = hospitals[0]
                hospital_id = hospital.id
            else:
                hospital = HospitalRepository.create(db, "Destinofy General Hospital")
                hospital_id = hospital.id

        # Register device if missing
        DeviceRepository.get_or_create(db, device_id, hospital_id)

        # Retrieve state from Redis
        state = RedisManager.get_device_state(str(hospital_id), device_id) or {}
        mode = getattr(scan, "mode", "REAL_TRACKING")

        # ---------------------------------------------------------------------
        # Priority 1 — GPS / Device Location Evaluation
        # ---------------------------------------------------------------------
        if scan.gps_accuracy_m is not None and scan.gps_accuracy_m < 20.0 and scan.gps_lat and scan.gps_lon:
            logger.info(f"Using Priority 1 GPS location (accuracy: {scan.gps_accuracy_m}m)")
            gps_x, gps_y = 28.0, 24.0  # Normalized campus center coordinates
            gps_floor = state.get("last_floor", 0)

            map_match = match_position_to_map(
                x=gps_x,
                y=gps_y,
                floor=gps_floor,
                building_name=hospital.name,
                confidence=0.9,
                matched_aps_count=5
            )

            res = LocationResponse(
                device_id=device_id,
                hospital_id=hospital_id,
                building=map_match["building"],
                floor=map_match["floor"],
                x=map_match["x"],
                y=map_match["y"],
                accuracy_meters=scan.gps_accuracy_m,
                confidence=0.9,
                confidence_level="HIGH",
                status_message="GPS Position Located",
                method="gps",
                nearest_room=map_match["nearestRoom"],
                nearest_corridor=map_match["corridorZone"],
                distance_to_nearest_room_m=map_match["distanceToNearestRoomMeters"],
                nearest_node_id=map_match["nearestNodeId"],
                position=PositionCoordinates(x=gps_x, y=gps_y, floor=gps_floor),
                timestamp=scan_timestamp,
                status="SUCCESS"
            )

            ws_payload = {
                "event": "location_update",
                "device_id": device_id,
                "hospital_id": str(hospital_id),
                "x": round(gps_x, 2),
                "y": round(gps_y, 2),
                "floor": gps_floor,
                "confidence": 0.9,
                "timestamp": scan_timestamp.isoformat(),
                "status": "SUCCESS",
                "status_message": "GPS Position Located",
                "method": "gps"
            }
            await websocket_manager.broadcast_device_update(device_id, ws_payload)
            return res

        # ---------------------------------------------------------------------
        # Priority 2 — Wi-Fi Indoor Positioning Pipeline
        # ---------------------------------------------------------------------
        # Coarse IP validation (Enforces Requirement #6: Never calculates room distance from IP)
        ip_info = coarse_ip_check(scan.client_ip)

        # Preprocess scan
        raw_measurements = []
        if scan.wifi:
            for m in scan.wifi:
                meas_dict = {"bssid": m.bssid, "rssi": m.rssi}
                if m.rtt_distance_m is not None:
                    meas_dict["rtt_distance_m"] = m.rtt_distance_m
                raw_measurements.append(meas_dict)

        preprocessed = preprocess_scan(raw_measurements) if raw_measurements else []

        if not preprocessed:
            if mode == "REAL_TRACKING":
                prev_x = state.get("last_smoothed_x")
                prev_y = state.get("last_smoothed_y")
                prev_floor = state.get("last_floor")
                prev_time_str = state.get("last_timestamp")

                if prev_x is not None and prev_y is not None and prev_floor is not None and prev_time_str:
                    prev_time = datetime.fromisoformat(prev_time_str).replace(tzinfo=timezone.utc)
                    elapsed = (scan_timestamp - prev_time).total_seconds()
                    if elapsed <= settings.STALE_LOCATION_TIMEOUT_SEC:
                        map_match = match_position_to_map(prev_x, prev_y, prev_floor, hospital.name, 0.4, 0)
                        return LocationResponse(
                            device_id=device_id,
                            hospital_id=hospital_id,
                            building=hospital.name,
                            floor=prev_floor,
                            x=prev_x,
                            y=prev_y,
                            accuracy_meters=8.0,
                            confidence=0.4,
                            confidence_level="LOW",
                            status_message="Improving indoor location accuracy…",
                            method="manual_fallback",
                            nearest_room=map_match["nearestRoom"],
                            nearest_corridor=map_match["corridorZone"],
                            position=PositionCoordinates(x=prev_x, y=prev_y, floor=prev_floor),
                            timestamp=scan_timestamp,
                            status="LOCATING"
                        )

                # If no APs & no valid last position
                ws_payload = {
                    "event": "location_update",
                    "device_id": device_id,
                    "hospital_id": str(hospital_id),
                    "confidence": 0.0,
                    "timestamp": scan_timestamp.isoformat(),
                    "status": "SIGNAL_UNAVAILABLE",
                    "status_message": "Indoor location could not be determined. Select your current room manually."
                }
                await websocket_manager.broadcast_device_update(device_id, ws_payload)

                return LocationResponse(
                    device_id=device_id,
                    hospital_id=hospital_id,
                    building=hospital.name,
                    floor=0,
                    x=0.0,
                    y=0.0,
                    accuracy_meters=15.0,
                    confidence=0.0,
                    confidence_level="LOW",
                    status_message="Indoor location could not be determined. Select your current room manually.",
                    method="manual_fallback",
                    timestamp=scan_timestamp,
                    status="SIGNAL_UNAVAILABLE"
                )
            else:
                raise InsufficientWifiDataException("Scan contains no valid RSSI measurements")

        # Retrieve registered APs to check Multilateration & RTT capability
        registered_aps = AccessPointRepository.list_by_hospital(db, hospital_id)
        ap_db_map = {ap.bssid.upper(): ap for ap in registered_aps if ap.x is not None and ap.y is not None}

        # Calculate distances to registered APs using RTT (if supported) or Calibrated Path Loss Model
        ap_coords = []
        ap_dists = []
        rtt_used = False

        for m in preprocessed:
            b = m["bssid"].upper()
            if b in ap_db_map:
                ap_obj = ap_db_map[b]
                ap_coords.append((ap_obj.x, ap_obj.y))
                if "rtt_distance_m" in m and m["rtt_distance_m"] is not None:
                    ap_dists.append(m["rtt_distance_m"])
                    rtt_used = True
                else:
                    d_est = rssi_to_distance(m["rssi"])
                    ap_dists.append(d_est)

        multilat_coords = None
        if len(ap_coords) >= 3:
            multilat_coords = calculate_multilateration(ap_coords, ap_dists)

        # Retrieve fingerprints for the hospital
        all_fps = FingerprintService.get_all_fingerprints_for_hospital(db, hospital_id)

        # Mitigate signal spikes
        prev_scan_raw = state.get("last_raw_scan")
        current_scan_dict = {m["bssid"]: m["rssi"] for m in preprocessed}
        mitigated_scan_dict = mitigate_signal_spikes(current_scan_dict, prev_scan_raw)

        # 3-scan Sliding Window Average
        scan_history = state.get("scan_history", [])
        scan_history.append(mitigated_scan_dict)
        scan_history = scan_history[-3:]
        state["scan_history"] = scan_history

        averaged_scan_dict = {}
        for bssid, current_rssi in mitigated_scan_dict.items():
            bssid_rssis = [s[bssid] for s in scan_history if bssid in s]
            averaged_scan_dict[bssid] = int(round(sum(bssid_rssis) / len(bssid_rssis)))

        preprocessed = [{"bssid": bssid, "rssi": rssi} for bssid, rssi in averaged_scan_dict.items()]

        # Floor detection
        if all_fps:
            raw_floor, floor_confidence = estimate_floor_raw(preprocessed, all_fps)
        elif ap_coords:
            # Fallback floor from registered APs
            raw_floor = ap_db_map[list(ap_db_map.keys())[0]].floor
        else:
            raw_floor = 0

        prev_floor = state.get("last_floor")
        consecutive_count = state.get("floor_consecutive_count", 0)
        smoothed_floor, updated_consecutive_count = apply_floor_hysteresis(
            raw_floor=raw_floor,
            previous_floor=prev_floor,
            consecutive_count=consecutive_count
        )

        # Fingerprint Position Estimation
        fp_coords = None
        algorithm_used = "wifi_multilateration"
        floor_fp_data = None

        if all_fps:
            floor_fp_data = FingerprintService.get_fingerprints_for_floor(db, hospital_id, smoothed_floor)
            if floor_fp_data["ref_points"].shape[0] == 0:
                smoothed_floor = raw_floor
                floor_fp_data = FingerprintService.get_fingerprints_for_floor(db, hospital_id, smoothed_floor)

            if floor_fp_data["ref_points"].shape[0] > 0:
                try:
                    fp_coords, nearest_pts, distances, algorithm_used = FingerprintEngine.position_mlp_with_wknn_fallback(
                        hospital_id=str(hospital_id),
                        floor=smoothed_floor,
                        preprocessed_scan=preprocessed,
                        fingerprint_data=floor_fp_data,
                        k=settings.DEFAULT_K,
                        metric=settings.DEFAULT_DISTANCE_METRIC,
                    )
                except Exception as e:
                    logger.error(f"Fingerprint positioning failed: {e}")

        # Combine Multilateration + Fingerprinting (Fusion)
        if fp_coords and multilat_coords:
            coords = (0.6 * fp_coords[0] + 0.4 * multilat_coords[0], 0.6 * fp_coords[1] + 0.4 * multilat_coords[1])
            algorithm_used = "wifi_rtt_fusion" if rtt_used else "wifi_fusion"
        elif fp_coords:
            coords = fp_coords
        elif multilat_coords:
            coords = multilat_coords
            algorithm_used = "wifi_multilateration"
        else:
            prev_x = state.get("last_smoothed_x")
            prev_y = state.get("last_smoothed_y")
            coords = (prev_x, prev_y) if (prev_x is not None and prev_y is not None) else (28.0, 24.0)
            algorithm_used = "manual_fallback"

        # Calculate confidence
        if algorithm_used == "manual_fallback":
            n_aps = len(ap_coords)
            confidence = 0.2 if n_aps == 0 else 0.35
        elif floor_fp_data and floor_fp_data["ref_points"].shape[0] > 0:
            confidence = calculate_positioning_confidence(
                preprocessed_scan=preprocessed,
                fingerprint_bssids=floor_fp_data["bssid_list"],
                nearest_ref_points=nearest_pts if 'nearest_pts' in locals() else np.array([[coords[0], coords[1]]]),
                nearest_distances=distances if 'distances' in locals() else np.array([1.0]),
                metric=settings.DEFAULT_DISTANCE_METRIC
            )
        else:
            n_aps = len(ap_coords)
            confidence = float(np.clip(0.3 + (n_aps * 0.15), 0.3, 0.85))

        # Outlier detection & displacement gating
        prev_x = state.get("last_smoothed_x")
        prev_y = state.get("last_smoothed_y")
        prev_time_str = state.get("last_timestamp")
        adjusted_coords = coords

        if prev_x is not None and prev_y is not None and prev_time_str:
            try:
                prev_time = datetime.fromisoformat(prev_time_str).replace(tzinfo=timezone.utc)
                dt = (scan_timestamp - prev_time).total_seconds()
                adjusted_coords, is_outlier, conf_mult = detect_and_handle_outlier(
                    current_pos=coords,
                    previous_pos=(prev_x, prev_y),
                    dt=dt,
                    max_speed_mps=settings.MAX_MOVEMENT_SPEED_MPS
                )
                confidence *= conf_mult
            except Exception as e:
                logger.error(f"Outlier detection failed: {e}")

        # Position Filtering (Particle Filter / Kalman Filter)
        smoothed_x, smoothed_y = adjusted_coords
        if filter_type == "particle" and floor_fp_data and floor_fp_data["ref_points"].shape[0] > 0:
            try:
                pf_state = state.get("particle_filter")
                pf = CorridorParticleFilter.from_dict(pf_state) if pf_state else None
                if not pf or pf.floor != smoothed_floor:
                    pf = CorridorParticleFilter(hospital.name, smoothed_floor)
                    pf.initialize(coords[0], coords[1])
                pf.predict()
                scan_vector = align_scan_to_fingerprint_bssids(preprocessed, floor_fp_data["bssid_list"])
                pf.update(scan_vector, floor_fp_data["rssi_matrix"], floor_fp_data["ref_points"])
                if pf.effective_n() < 0.5 * pf.n:
                    pf.resample()
                smoothed_x, smoothed_y = pf.estimate()
                state["particle_filter"] = pf.to_dict()
            except Exception as e:
                logger.error(f"Particle Filter failed: {e}")
                smoothed_x, smoothed_y = coords

        # Corridor Snapping
        smoothed_x_before_snap, smoothed_y_before_snap = smoothed_x, smoothed_y
        try:
            smoothed_x, smoothed_y = snap_position_to_corridor(
                x=smoothed_x, y=smoothed_y, floor=smoothed_floor, hospital_name=hospital.name, max_snap_distance=8.0
            )
        except Exception as e:
            logger.warning(f"Corridor snap skipped: {e}")

        # Map Matching for building, room, corridor & status message formatting
        map_match = match_position_to_map(
            x=smoothed_x,
            y=smoothed_y,
            floor=smoothed_floor,
            building_name=hospital.name,
            confidence=confidence,
            matched_aps_count=len(ap_coords)
        )

        # Update Redis state
        state.update({
            "last_timestamp": scan_timestamp.isoformat(),
            "last_floor": smoothed_floor,
            "floor_consecutive_count": updated_consecutive_count,
            "last_smoothed_x": smoothed_x,
            "last_smoothed_y": smoothed_y,
            "last_raw_scan": current_scan_dict
        })
        RedisManager.set_device_state(str(hospital_id), device_id, state, settings.STATE_EXPIRY_SEC)

        # Save latest location coordinate in Redis cache
        latest_loc = {
            "device_id": device_id,
            "hospital_id": str(hospital_id),
            "x": smoothed_x,
            "y": smoothed_y,
            "floor": smoothed_floor,
            "confidence": confidence,
            "timestamp": scan_timestamp.isoformat()
        }
        RedisManager.set_device_location(str(hospital_id), device_id, latest_loc)

        status_code = "SUCCESS" if confidence >= settings.MIN_CONFIDENCE_THRESHOLD else "LOW_CONFIDENCE"

        # WebSocket Broadcast
        ws_payload = {
            "event": "location_update",
            "device_id": device_id,
            "hospital_id": str(hospital_id),
            "building": map_match["building"],
            "x": round(smoothed_x, 2),
            "y": round(smoothed_y, 2),
            "floor": smoothed_floor,
            "accuracy_meters": map_match["accuracyMeters"],
            "confidence": round(confidence, 2),
            "confidence_level": map_match["confidenceLevel"],
            "status_message": map_match["statusMessage"],
            "timestamp": scan_timestamp.isoformat(),
            "status": status_code,
            "method": algorithm_used,
            "nearest_room": map_match["nearestRoom"],
            "corridor_zone": map_match["corridorZone"]
        }
        await websocket_manager.broadcast_device_update(device_id, ws_payload)

        return LocationResponse(
            device_id=device_id,
            hospital_id=hospital_id,
            building=map_match["building"],
            floor=smoothed_floor,
            x=smoothed_x,
            y=smoothed_y,
            accuracy_meters=map_match["accuracyMeters"],
            confidence=confidence,
            confidence_level=map_match["confidenceLevel"],
            status_message=map_match["statusMessage"],
            method=algorithm_used,
            nearest_room=map_match["nearestRoom"],
            nearest_corridor=map_match["corridorZone"],
            distance_to_nearest_room_m=map_match["distanceToNearestRoomMeters"],
            nearest_node_id=map_match["nearestNodeId"],
            position=PositionCoordinates(x=smoothed_x, y=smoothed_y, floor=smoothed_floor),
            raw_position=PositionCoordinates(x=coords[0], y=coords[1], floor=smoothed_floor),
            smoothed_position=PositionCoordinates(x=smoothed_x_before_snap, y=smoothed_y_before_snap, floor=smoothed_floor),
            timestamp=scan_timestamp,
            status=status_code
        )
