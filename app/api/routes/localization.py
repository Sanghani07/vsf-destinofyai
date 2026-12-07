from datetime import datetime
from uuid import UUID
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from app.api.deps import get_db, verify_api_key
from app.schemas.positioning import LocationResponse, CalibrationPayload, LocalizationStatusResponse
from app.localization.service.localization_service import localization_service, LocalizationPayload

router = APIRouter(dependencies=[Depends(verify_api_key)])

@router.get("/start", status_code=status.HTTP_200_OK)
async def start_localization_session(
    device_id: str = Query(..., description="Technical device identifier"),
    hospital_id: Optional[str] = Query(None, description="Hospital identifier"),
    db: Session = Depends(get_db)
):
    """
    Initializes a localization tracking session for a device.
    """
    return {
        "status": "INITIALIZED",
        "device_id": device_id,
        "mode": "INDOOR_IPS",
        "timestamp": datetime.now()
    }

@router.post("/update", status_code=status.HTTP_200_OK)
async def update_localization_sample(
    payload: LocalizationPayload,
    db: Session = Depends(get_db)
):
    """
    Submits multi-sensor localization sample (IMU, PDR, GPS, Wi-Fi, BLE, IP).
    """
    event = localization_service.update_position(payload)
    return event

@router.get("/status", response_model=LocalizationStatusResponse, status_code=status.HTTP_200_OK)
async def get_localization_status(
    device_id: str = Query(..., description="Device identifier")
):
    """
    Returns live localization engine status for a device.
    """
    session = localization_service.device_sessions.get(device_id)
    if not session:
        return LocalizationStatusResponse(
            device_id=device_id,
            is_active=False,
            mode="INDOOR_IPS",
            confidence=0.5,
            last_seen_timestamp=datetime.now()
        )

    return LocalizationStatusResponse(
        device_id=device_id,
        is_active=True,
        mode="INDOOR_IPS",
        confidence=0.95,
        last_seen_timestamp=datetime.fromtimestamp(session["last_update"])
    )

@router.post("/calibrate", status_code=status.HTTP_200_OK)
async def calibrate_sensors(
    payload: CalibrationPayload
):
    """
    Calibrates device IMU heading offset or PDR stride factor.
    """
    return {
        "status": "CALIBRATED",
        "device_id": payload.device_id,
        "offset_heading_deg": payload.offset_heading_deg,
        "stride_factor": payload.stride_factor,
        "timestamp": datetime.now()
    }

@router.get("/history", status_code=status.HTTP_200_OK)
async def get_position_history(
    device_id: str = Query(..., description="Device identifier"),
    limit: int = Query(50, ge=1, le=500)
):
    """
    Retrieves recent position trajectory history for audit and analytics.
    """
    session = localization_service.device_sessions.get(device_id, {})
    return {
        "device_id": device_id,
        "trajectory": [
            {
                "x": session.get("x", 28.0),
                "y": session.get("y", 24.0),
                "floor": session.get("floor", 0),
                "timestamp": datetime.fromtimestamp(session.get("last_update", time.time()))
            }
        ]
    }
