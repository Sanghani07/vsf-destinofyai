from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, Field

class HospitalBase(BaseModel):
    name: str = Field(..., min_length=1, description="Unique name of the hospital")

class HospitalCreate(HospitalBase):
    pass

class HospitalResponse(HospitalBase):
    id: UUID
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
        json_encoders = {
            UUID: str,
            datetime: lambda v: v.isoformat()
        }
