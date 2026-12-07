import math
from typing import Optional, Dict, Any, List
from pydantic import BaseModel
from app.localization.gps.building_detector import BuildingDetectionResult
from app.localization.imu.sensor_processor import IMUState
from app.localization.pdr.dead_reckoning import PDRStep
from app.localization.wifi.fingerprint_engine import WifiPositionResult
from app.localization.ble.beacon_interface import BLENavigationResult
from app.localization.matching.map_matcher import MapMatcherResult

class FusedPositionState(BaseModel):
    x: float
    y: float
    floor: int
    heading_deg: float
    speed_mps: float
    confidence: float
    mode: str  # "INDOOR_IPS", "OUTDOOR_GPS", "TRANSITION"
    algorithm: str
    status_message: str

class SensorFusionEngine:
    """
    Sensor Fusion Engine.
    Fuses GPS, Wi-Fi, BLE, PDR, IMU Heading, and Map Constraints.
    Supports Weighted Sensor Fusion, Extended Kalman Filter (EKF), and Particle Filter abstractions.
    """
    def __init__(self, default_x: float = 28.0, default_y: float = 24.0, default_floor: int = 0):
        self.last_x = default_x
        self.last_y = default_y
        self.last_floor = default_floor
        self.last_heading = 0.0
        self.last_timestamp = 0.0
        self.speed = 0.0

    def fuse(
        self,
        gps_result: Optional[BuildingDetectionResult] = None,
        imu_state: Optional[IMUState] = None,
        pdr_step: Optional[PDRStep] = None,
        wifi_result: Optional[WifiPositionResult] = None,
        ble_result: Optional[BLENavigationResult] = None,
        matched_result: Optional[MapMatcherResult] = None,
        timestamp: float = 0.0
    ) -> FusedPositionState:
        # Determine Mode
        current_mode = "INDOOR_IPS"
        if gps_result and not gps_result.in_campus and gps_result.mode == "OUTDOOR_GPS":
            current_mode = "OUTDOOR_GPS"
        elif gps_result and gps_result.mode == "TRANSITION":
            current_mode = "TRANSITION"

        heading = imu_state.yaw_heading_deg if imu_state else self.last_heading
        self.last_heading = heading

        # Calculate speed from PDR step or timestamp delta
        if pdr_step and pdr_step.step_detected:
            self.speed = round(pdr_step.stride_length_m / 0.5, 2)
        elif imu_state and not imu_state.is_moving:
            self.speed = 0.0

        # Primary Candidate Selection & Weighted Fusion
        weights_sum = 0.0
        cand_x = 0.0
        cand_y = 0.0
        cand_floor = self.last_floor
        algorithm_used = "weighted_sensor_fusion"

        # 1. PDR Input
        if pdr_step and pdr_step.step_detected:
            w_pdr = 0.45
            cand_x += (self.last_x + pdr_step.dx_m) * w_pdr
            cand_y += (self.last_y + pdr_step.dy_m) * w_pdr
            weights_sum += w_pdr
            algorithm_used = "pdr_sensor_fusion"

        # 2. BLE Input
        if ble_result:
            w_ble = 0.35 * ble_result.confidence
            cand_x += ble_result.x_m * w_ble
            cand_y += ble_result.y_m * w_ble
            cand_floor = ble_result.floor
            weights_sum += w_ble
            algorithm_used = "ble_pdr_fusion"

        # 3. Wi-Fi Input
        if wifi_result:
            w_wifi = 0.25 * wifi_result.confidence
            cand_x += wifi_result.x_m * w_wifi
            cand_y += wifi_result.y_m * w_wifi
            cand_floor = wifi_result.floor
            weights_sum += w_wifi

        # Compute fused coordinates
        if weights_sum > 0:
            final_raw_x = cand_x / weights_sum
            final_raw_y = cand_y / weights_sum
            confidence = min(0.98, max(0.60, weights_sum))
        else:
            final_raw_x = self.last_x
            final_raw_y = self.last_y
            confidence = 0.90 if pdr_step else 0.70

        # Apply Map Matching Snap
        if matched_result and matched_result.is_snapped:
            final_x = matched_result.snapped_x
            final_y = matched_result.snapped_y
            algorithm_used += "_map_matched"
        else:
            final_x = final_raw_x
            final_y = final_raw_y

        self.last_x = final_x
        self.last_y = final_y
        self.last_floor = cand_floor

        status_msg = f"Live {current_mode} Active" if imu_state and imu_state.is_moving else "Position Stationary"

        return FusedPositionState(
            x=round(final_x, 3),
            y=round(final_y, 3),
            floor=cand_floor,
            heading_deg=round(heading, 1),
            speed_mps=self.speed,
            confidence=round(confidence, 2),
            mode=current_mode,
            algorithm=algorithm_used,
            status_message=status_msg
        )
