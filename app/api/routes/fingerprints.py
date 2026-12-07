from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.api.deps import get_db, verify_api_key
from app.schemas.fingerprints import FingerprintCreate, FingerprintResponse, FingerprintImportExportSchema
from app.services.calibration_service import CalibrationService
from app.core.exceptions import DestinofyException

router = APIRouter(dependencies=[Depends(verify_api_key)])

@router.post("", response_model=FingerprintResponse, status_code=status.HTTP_201_CREATED)
def create_fingerprint(schema: FingerprintCreate, db: Session = Depends(get_db)):
    """Creates a new fingerprint calibration coordinate with signal measurements."""
    try:
        return CalibrationService.create_fingerprint(db, schema)
    except DestinofyException as e:
        raise e
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal error: {str(e)}"
        )


@router.delete("/{fp_id}", status_code=status.HTTP_200_OK)
def delete_fingerprint(fp_id: UUID, db: Session = Depends(get_db)):
    """Deletes a fingerprint calibration coordinate."""
    success = CalibrationService.delete_fingerprint(db, fp_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Fingerprint not found"
        )
    return {"message": "Fingerprint deleted successfully"}


@router.get("/hospital/{hospital_id}", response_model=List[FingerprintResponse])
def list_by_hospital(hospital_id: UUID, db: Session = Depends(get_db)):
    """Lists all fingerprints registered to a hospital."""
    try:
        return CalibrationService.list_by_hospital(db, hospital_id)
    except DestinofyException as e:
        raise e


@router.get("/hospital/{hospital_id}/floor/{floor}", response_model=List[FingerprintResponse])
def list_by_floor(hospital_id: UUID, floor: int, db: Session = Depends(get_db)):
    """Lists all fingerprints on a specific floor of a hospital."""
    try:
        return CalibrationService.list_by_floor(db, hospital_id, floor)
    except DestinofyException as e:
        raise e


@router.get("/hospital/{hospital_id}/export", response_model=List[FingerprintImportExportSchema])
def export_dataset(hospital_id: UUID, db: Session = Depends(get_db)):
    """Exports the entire fingerprint dataset for a hospital in portable schema structure."""
    try:
        return CalibrationService.export_dataset(db, hospital_id)
    except DestinofyException as e:
        raise e


@router.post("/hospital/{hospital_id}/import", status_code=status.HTTP_201_CREATED)
def import_dataset(hospital_id: UUID, dataset: List[FingerprintImportExportSchema], db: Session = Depends(get_db)):
    """Imports a fingerprint dataset into a hospital database."""
    try:
        count = CalibrationService.import_dataset(db, hospital_id, dataset)
        return {"message": f"Successfully imported {count} fingerprints"}
    except DestinofyException as e:
        raise e
