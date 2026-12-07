from datetime import datetime
from uuid import UUID
from typing import Optional
from pydantic import BaseModel, Field, field_validator

class AccessPointBase(BaseModel):
    bssid: str = Field(..., description="Normalized BSSID (MAC Address)")
    ssid: Optional[str] = Field(None, description="SSID name")
    floor: int = Field(..., description="Floor number")
    x: Optional[float] = Field(None, description="X coordinate of AP location")
    y: Optional[float] = Field(None, description="Y coordinate of AP location")
    is_active: bool = Field(True, description="Whether the AP is active")

    @field_validator("bssid")
    @classmethod
    def validate_bssid(cls, v: str) -> str:
        # Basic MAC address validation and normalization
        cleaned = v.replace("-", ":").replace(".", ":").upper().strip()
        parts = cleaned.split(":")
        if len(parts) != 6 or not all(len(p) <= 2 for p in parts):
            raise ValueError("Invalid MAC address / BSSID format")
        return cleaned

class AccessPointCreate(AccessPointBase):
    hospital_id: UUID

class AccessPointUpdate(BaseModel):
    ssid: Optional[str] = None
    floor: Optional[int] = None
    x: Optional[float] = None
    y: Optional[float] = None
    is_active: Optional[bool] = None

class AccessPointResponse(AccessPointBase):
    id: UUID
    hospital_id: UUID
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
        json_encoders = {
            UUID: str,
            datetime: lambda v: v.isoformat()
        }
