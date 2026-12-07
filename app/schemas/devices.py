from datetime import datetime
from uuid import UUID
from typing import Optional
from pydantic import BaseModel

class DeviceBase(BaseModel):
    id: str
    hospital_id: UUID
    name: Optional[str] = None

class DeviceCreate(DeviceBase):
    pass

class DeviceResponse(DeviceBase):
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
