from typing import List, Dict, Any
from uuid import UUID
from sqlalchemy.orm import Session
from app.database.repositories import HospitalRepository, FingerprintRepository
from app.database.models import Fingerprint, FingerprintMeasurement
from app.schemas.fingerprints import FingerprintCreate, FingerprintImportExportSchema
from app.services.fingerprint_service import FingerprintService
from app.core.exceptions import HospitalNotFoundException, NoFingerprintDataException, InvalidRssiException

class CalibrationService:
    @staticmethod
    def create_fingerprint(db: Session, schema: FingerprintCreate) -> Fingerprint:
        # Verify hospital exists
        hospital = HospitalRepository.get_by_id(db, schema.hospital_id)
        if not hospital:
            raise HospitalNotFoundException(str(schema.hospital_id))

        # Validate RSSI ranges
        for meas in schema.wifi:
            if not (-100 <= meas.rssi <= -10):
                raise InvalidRssiException(f"RSSI value {meas.rssi} out of valid bounds [-100, -10]")

        # Create fingerprint
        wifi_dicts = [{"bssid": m.bssid, "rssi": m.rssi} for m in schema.wifi]
        db_fp = FingerprintRepository.create(
            db=db,
            hospital_id=schema.hospital_id,
            floor=schema.floor,
            x=schema.x,
            y=schema.y,
            wifi_measurements=wifi_dicts
        )
        
        # Invalidate cache
        FingerprintService.invalidate_cache(schema.hospital_id)
        return db_fp

    @staticmethod
    def delete_fingerprint(db: Session, fp_id: UUID) -> bool:
        fp = FingerprintRepository.get_by_id(db, fp_id)
        if not fp:
            return False
        
        hospital_id = fp.hospital_id
        success = FingerprintRepository.delete(db, fp_id)
        
        if success:
            FingerprintService.invalidate_cache(hospital_id)
        return success

    @staticmethod
    def list_by_hospital(db: Session, hospital_id: UUID) -> List[Fingerprint]:
        hospital = HospitalRepository.get_by_id(db, hospital_id)
        if not hospital:
            raise HospitalNotFoundException(str(hospital_id))
        return FingerprintRepository.list_by_hospital(db, hospital_id)

    @staticmethod
    def list_by_floor(db: Session, hospital_id: UUID, floor: int) -> List[Fingerprint]:
        hospital = HospitalRepository.get_by_id(db, hospital_id)
        if not hospital:
            raise HospitalNotFoundException(str(hospital_id))
        return FingerprintRepository.list_by_floor(db, hospital_id, floor)

    @staticmethod
    def export_dataset(db: Session, hospital_id: UUID) -> List[FingerprintImportExportSchema]:
        hospital = HospitalRepository.get_by_id(db, hospital_id)
        if not hospital:
            raise HospitalNotFoundException(str(hospital_id))
        
        fps = FingerprintRepository.list_by_hospital(db, hospital_id)
        
        export_data = []
        for fp in fps:
            wifi = [{"bssid": m.bssid, "rssi": m.rssi} for m in fp.measurements]
            export_data.append(FingerprintImportExportSchema(
                floor=fp.floor,
                x=fp.x,
                y=fp.y,
                wifi=wifi
            ))
        return export_data

    @staticmethod
    def import_dataset(db: Session, hospital_id: UUID, dataset: List[FingerprintImportExportSchema]) -> int:
        hospital = HospitalRepository.get_by_id(db, hospital_id)
        if not hospital:
            raise HospitalNotFoundException(str(hospital_id))

        count = 0
        for item in dataset:
            # Validate RSSI ranges
            for meas in item.wifi:
                if not (-100 <= meas.rssi <= -10):
                    raise InvalidRssiException(f"RSSI value {meas.rssi} out of valid bounds [-100, -10]")

            wifi_dicts = [{"bssid": m.bssid, "rssi": m.rssi} for m in item.wifi]
            FingerprintRepository.create(
                db=db,
                hospital_id=hospital_id,
                floor=item.floor,
                x=item.x,
                y=item.y,
                wifi_measurements=wifi_dicts
            )
            count += 1
        
        FingerprintService.invalidate_cache(hospital_id)
        return count
