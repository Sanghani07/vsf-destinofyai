from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.api.deps import get_db, verify_api_key
from app.schemas.devices import DeviceResponse
from app.database.repositories import DeviceRepository, LocationHistoryRepository, HospitalRepository
from app.cache.redis import RedisManager

router = APIRouter(dependencies=[Depends(verify_api_key)])

@router.get("/hospital/{hospital_id}", response_model=List[DeviceResponse])
def list_devices(hospital_id: UUID, db: Session = Depends(get_db)):
    """Lists all active tracked devices registered to a hospital."""
    hospital = HospitalRepository.get_by_id(db, hospital_id)
    if not hospital:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Hospital not found"
        )
    return DeviceRepository.list_by_hospital(db, hospital_id)


@router.get("/{device_id}/history")
def get_device_history(device_id: str, limit: int = 100, db: Session = Depends(get_db)):
    """Retrieves historical locations logged for a device."""
    device = DeviceRepository.get_by_id(db, device_id)
    if not device:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Device not found"
        )
    history = LocationHistoryRepository.get_device_history(db, device_id, limit)
    return [
        {
            "id": h.id,
            "device_id": h.device_id,
            "hospital_id": h.hospital_id,
            "x": h.x,
            "y": h.y,
            "floor": h.floor,
            "confidence": h.confidence,
            "algorithm": h.algorithm,
            "timestamp": h.timestamp.isoformat()
        } for h in history
    ]


@router.get("/{device_id}/hospital/{hospital_id}/state")
def get_device_tracking_state(device_id: str, hospital_id: UUID):
    """Retrieves current in-memory/Redis tracking state (e.g. Kalman state) for debugging."""
    state = RedisManager.get_device_state(str(hospital_id), device_id)
    if not state:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active tracking state found for this device"
        )
    return state
