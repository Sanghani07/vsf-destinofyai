from datetime import datetime
from uuid import UUID
from typing import List, Optional
from pydantic import BaseModel, Field, field_validator

class WifiScanMeasurement(BaseModel):
    bssid: str = Field(..., description="BSSID of scanned Access Point")
    rssi: int = Field(..., ge=-100, le=-10, description="RSSI value in dBm")
    ssid: Optional[str] = Field(default=None, description="SSID of Access Point")
    frequency: Optional[int] = Field(default=None, description="Frequency in MHz (e.g. 2412, 5180)")
    channel: Optional[int] = Field(default=None, description="Wi-Fi Channel number")
    band: Optional[str] = Field(default=None, description="Wi-Fi Band: 2.4GHz, 5GHz, 6GHz")
    rtt_distance_m: Optional[float] = Field(default=None, description="Wi-Fi RTT (802.11mc) ranging distance in meters")

    @field_validator("bssid")
    @classmethod
    def validate_bssid(cls, v: str) -> str:
        cleaned = v.replace("-", ":").replace(".", ":").upper().strip()
        parts = cleaned.split(":")
        if len(parts) != 6:
            raise ValueError("Invalid MAC address / BSSID format")
        return cleaned

class WifiScanRequest(BaseModel):
    device_id: str = Field(..., description="Unique technical identifier for device/user")
    hospital_id: UUID = Field(..., description="Hospital identifier")
    timestamp: datetime = Field(default_factory=datetime.now, description="Timestamp of scan collection")
    wifi: List[WifiScanMeasurement] = Field(default=[], description="List of detected AP measurements")
    gps_lat: Optional[float] = Field(default=None, description="Latitude from GPS if available")
    gps_lon: Optional[float] = Field(default=None, description="Longitude from GPS if available")
    gps_accuracy_m: Optional[float] = Field(default=None, description="GPS accuracy in meters")
    client_ip: Optional[str] = Field(default=None, description="Client IP address for coarse check")
    mode: str = Field(default="REAL_TRACKING", description="Tracking mode: REAL_TRACKING or SIMULATION")

class PositionCoordinates(BaseModel):
    x: float
    y: float
    floor: int

class LocationResponse(BaseModel):
    device_id: str
    hospital_id: UUID
    building: str = "Destinofy Campus"
    floor: int
    x: float
    y: float
    accuracy_meters: float = 3.0
    confidence: float = 0.8
    confidence_level: str = "HIGH"  # HIGH, MEDIUM, LOW
    status_message: str = "Locating position..."
    method: str = "wifi_fusion"     # gps, wifi_fusion, wifi_multilateration, wifi_fingerprint, manual_fallback
    nearest_room: Optional[str] = None
    nearest_corridor: Optional[str] = None
    distance_to_nearest_room_m: Optional[float] = None
    nearest_node_id: Optional[str] = None
    position: Optional[PositionCoordinates] = None
    raw_position: Optional[PositionCoordinates] = None
    smoothed_position: Optional[PositionCoordinates] = None
    timestamp: datetime
    status: Optional[str] = "SUCCESS"  # SUCCESS, LOW_CONFIDENCE, SIGNAL_UNAVAILABLE

class RoutePoint(BaseModel):
    x: float
    y: float
    floor: int

class RouteRequest(BaseModel):
    hospital_id: UUID
    start: RoutePoint
    end: RoutePoint

class RouteResponse(BaseModel):
    path: List[RoutePoint]
    total_distance: float

class CalibrationPayload(BaseModel):
    device_id: str
    hospital_id: UUID
    sensor_type: str = "IMU"  # "IMU", "PDR", "FINGERPRINT"
    offset_heading_deg: float = 0.0
    stride_factor: float = 1.0

class LocalizationStatusResponse(BaseModel):
    device_id: str
    is_active: bool
    mode: str
    confidence: float
    battery_saving: bool = False
    active_sensors: List[str] = ["IMU", "PDR", "GPS", "WIFI"]
    last_seen_timestamp: datetime
