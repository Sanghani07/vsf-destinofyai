from datetime import datetime
from uuid import UUID
from typing import List
from pydantic import BaseModel, Field, field_validator

class MeasurementBase(BaseModel):
    bssid: str = Field(..., description="BSSID of the AP")
    rssi: int = Field(..., ge=-100, le=-10, description="Signal strength in dBm")

    @field_validator("bssid")
    @classmethod
    def validate_bssid(cls, v: str) -> str:
        cleaned = v.replace("-", ":").replace(".", ":").upper().strip()
        parts = cleaned.split(":")
        if len(parts) != 6:
            raise ValueError("Invalid MAC address / BSSID format")
        return cleaned

class FingerprintCreate(BaseModel):
    hospital_id: UUID
    floor: int = Field(..., description="Floor number")
    x: float = Field(..., description="X coordinate")
    y: float = Field(..., description="Y coordinate")
    wifi: List[MeasurementBase] = Field(..., min_length=1, description="Wi-Fi AP RSSI observations")

class FingerprintMeasurementResponse(BaseModel):
    bssid: str
    rssi: int

    class Config:
        from_attributes = True

class FingerprintResponse(BaseModel):
    id: UUID
    hospital_id: UUID
    floor: int
    x: float
    y: float
    created_at: datetime
    measurements: List[FingerprintMeasurementResponse]

    class Config:
        from_attributes = True
        json_encoders = {
            UUID: str,
            datetime: lambda v: v.isoformat()
        }

class FingerprintImportExportSchema(BaseModel):
    floor: int
    x: float
    y: float
    wifi: List[MeasurementBase]
