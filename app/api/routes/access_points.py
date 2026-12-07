from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.api.deps import get_db, verify_api_key
from app.schemas.access_points import AccessPointCreate, AccessPointUpdate, AccessPointResponse
from app.database.repositories import AccessPointRepository, HospitalRepository
from app.services.fingerprint_service import FingerprintService

router = APIRouter(dependencies=[Depends(verify_api_key)])

@router.post("", response_model=AccessPointResponse, status_code=status.HTTP_201_CREATED)
def create_access_point(schema: AccessPointCreate, db: Session = Depends(get_db)):
    """Registers a new physical Access Point for a hospital."""
    hospital = HospitalRepository.get_by_id(db, schema.hospital_id)
    if not hospital:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Hospital not found"
        )
        
    existing = AccessPointRepository.get_by_bssid(db, schema.hospital_id, schema.bssid)
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Access Point with BSSID '{schema.bssid}' already exists for this hospital"
        )
        
    ap = AccessPointRepository.create(
        db=db,
        hospital_id=schema.hospital_id,
        bssid=schema.bssid,
        floor=schema.floor,
        ssid=schema.ssid,
        x=schema.x,
        y=schema.y,
        is_active=schema.is_active
    )
    
    # Invalidate fingerprint matrix cache as AP layout has changed
    FingerprintService.invalidate_cache(schema.hospital_id)
    return ap


@router.get("/hospital/{hospital_id}", response_model=List[AccessPointResponse])
def list_access_points(hospital_id: UUID, db: Session = Depends(get_db)):
    """Lists all Access Points registered to a hospital."""
    hospital = HospitalRepository.get_by_id(db, hospital_id)
    if not hospital:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Hospital not found"
        )
    return AccessPointRepository.list_by_hospital(db, hospital_id)


@router.patch("/{ap_id}", response_model=AccessPointResponse)
def update_access_point(ap_id: UUID, schema: AccessPointUpdate, db: Session = Depends(get_db)):
    """Updates an Access Point's parameters (e.g. coordinates, status)."""
    update_data = schema.model_dump(exclude_unset=True)
    ap = AccessPointRepository.update(db, ap_id, **update_data)
    if not ap:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Access Point not found"
        )
        
    FingerprintService.invalidate_cache(ap.hospital_id)
    return ap


@router.delete("/{ap_id}", status_code=status.HTTP_200_OK)
def delete_access_point(ap_id: UUID, db: Session = Depends(get_db)):
    """Removes an Access Point from the hospital database."""
    # We query the AP first to get hospital_id for cache invalidation
    from app.database.models import AccessPoint
    db_ap = db.query(AccessPoint).filter(AccessPoint.id == ap_id).first()
    if not db_ap:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Access Point not found"
        )
        
    h_id = db_ap.hospital_id
    db.delete(db_ap)
    db.commit()
    
    FingerprintService.invalidate_cache(h_id)
    return {"message": "Access Point deleted successfully"}
