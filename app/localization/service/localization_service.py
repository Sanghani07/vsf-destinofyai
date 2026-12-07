import time
from typing import Dict, Any, Optional, List
from pydantic import BaseModel

from app.localization.gps.building_detector import GPSBuildingDetector, GPSPosition
from app.localization.imu.sensor_processor import IMUSensorProcessor, IMUPayload
from app.localization.pdr.dead_reckoning import PedestrianDeadReckoning
from app.localization.wifi.fingerprint_engine import WifiFingerprintEngine, WifiMeasurement
from app.localization.ble.beacon_interface import BLEBeaconInterface, BLEBeaconScan
from app.localization.fusion.sensor_fusion import SensorFusionEngine, FusedPositionState
from app.localization.matching.map_matcher import MapMatcher, LineSegment

class LocalizationPayload(BaseModel):
    device_id: str
    hospital_id: Optional[str] = None
    gps: Optional[GPSPosition] = None
    imu: Optional[IMUPayload] = None
    wifi_scans: Optional[List[WifiMeasurement]] = None
    ble_scans: Optional[List[BLEBeaconScan]] = None
    client_ip: Optional[str] = None
    current_x: Optional[float] = None
    current_y: Optional[float] = None
    current_floor: Optional[int] = 0

class PositionUpdateEvent(BaseModel):
    x: float
    y: float
    floor: int
    heading: float
    speed: float
    confidence: float
    mode: str
    status_message: str
    timestamp: float

class LocalizationService:
    """
    Core Localization Service Manager.
    Orchestrates GPS, IMU, PDR, Wi-Fi, BLE, Sensor Fusion, and Map Matching.
    Emits 1-second structured WebSocket position_update payloads.
    """
    def __init__(self):
        self.gps_detector = GPSBuildingDetector()
        self.imu_processor = IMUSensorProcessor()
        self.pdr_engine = PedestrianDeadReckoning()
        self.wifi_engine = WifiFingerprintEngine()
        self.ble_interface = BLEBeaconInterface()
        self.fusion_engine = SensorFusionEngine()
        self.map_matcher = MapMatcher()
        self.device_sessions: Dict[str, Dict[str, Any]] = {}

    def update_position(
        self,
        payload: LocalizationPayload,
        corridor_segments: Optional[List[LineSegment]] = None
    ) -> PositionUpdateEvent:
        now = time.time()
        dev_id = payload.device_id

        session = self.device_sessions.setdefault(dev_id, {
            "x": payload.current_x if payload.current_x is not None else 28.0,
            "y": payload.current_y if payload.current_y is not None else 24.0,
            "floor": payload.current_floor if payload.current_floor is not None else 0,
            "last_update": now
        })

        curr_x = session["x"]
        curr_y = session["y"]

        # 1. GPS Building Detection
        gps_res = self.gps_detector.detect(payload.gps, payload.client_ip)

        # 2. IMU Sensor Processing
        imu_state = self.imu_processor.process(payload.imu) if payload.imu else None

        # 3. PDR Step Tracking
        step_detected, pdr_x, pdr_y, pdr_step = False, curr_x, curr_y, None
        if imu_state and payload.imu:
            step_detected, pdr_x, pdr_y, pdr_step = self.pdr_engine.process_sample(
                acc_mag=imu_state.acc_magnitude,
                heading_deg=imu_state.yaw_heading_deg,
                current_x_m=curr_x,
                current_y_m=curr_y,
                timestamp=now
            )

        # 4. BLE & Wi-Fi Processing
        ble_res = self.ble_interface.compute_ble_position(payload.ble_scans, []) if payload.ble_scans else None
        wifi_res = None

        # 5. Map Matching
        matched_res = None
        if corridor_segments:
            matched_res = self.map_matcher.match_position(
                raw_x=pdr_x if step_detected else curr_x,
                raw_y=pdr_y if step_detected else curr_y,
                floor=session["floor"],
                corridor_segments=corridor_segments
            )

        # 6. Sensor Fusion
        fused = self.fusion_engine.fuse(
            gps_result=gps_res,
            imu_state=imu_state,
            pdr_step=pdr_step,
            wifi_result=wifi_res,
            ble_result=ble_res,
            matched_result=matched_res,
            timestamp=now
        )

        # 7. Floor Detection logic: Barometer if available, otherwise lift/stairs position
        detected_floor = fused.floor
        if imu_state and imu_state.altitude_m is not None:
            detected_floor = max(0, int(round(imu_state.altitude_m / 4.0)))

        # Update Session
        session["x"] = fused.x
        session["y"] = fused.y
        session["floor"] = detected_floor
        session["last_update"] = now

        return PositionUpdateEvent(
            x=fused.x,
            y=fused.y,
            floor=detected_floor,
            heading=fused.heading_deg,
            speed=fused.speed_mps,
            confidence=fused.confidence,
            mode=fused.mode,
            status_message=fused.status_message,
            timestamp=now
        )

localization_service = LocalizationService()
