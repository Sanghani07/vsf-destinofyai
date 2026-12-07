from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.api.deps import get_db, verify_api_key
from app.schemas.hospitals import HospitalCreate, HospitalResponse
from app.database.repositories import HospitalRepository

router = APIRouter(dependencies=[Depends(verify_api_key)])

@router.post("", response_model=HospitalResponse, status_code=status.HTTP_201_CREATED)
def create_hospital(schema: HospitalCreate, db: Session = Depends(get_db)):
    """Creates a new hospital configuration."""
    existing = HospitalRepository.get_by_name(db, schema.name)
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Hospital with name '{schema.name}' already exists"
        )
    return HospitalRepository.create(db, schema.name)


@router.get("", response_model=List[HospitalResponse])
def list_hospitals(db: Session = Depends(get_db)):
    """Lists all registered hospitals."""
    return HospitalRepository.list_all(db)


@router.delete("/{hospital_id}", status_code=status.HTTP_200_OK)
def delete_hospital(hospital_id: UUID, db: Session = Depends(get_db)):
    """Deletes a hospital and all its associated data (APs, fingerprints, history)."""
    success = HospitalRepository.delete(db, hospital_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Hospital not found"
        )
    return {"message": "Hospital deleted successfully"}
