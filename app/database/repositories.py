from typing import List, Optional, Union
from uuid import UUID
from datetime import datetime
from sqlalchemy.orm import Session
from sqlalchemy import and_
from app.database.models import Hospital, AccessPoint, Fingerprint, FingerprintMeasurement, Device, LocationHistory

class HospitalRepository:
    @staticmethod
    def create(db: Session, name: str) -> Hospital:
        db_hospital = Hospital(name=name)
        db.add(db_hospital)
        db.commit()
        db.refresh(db_hospital)
        return db_hospital

    @staticmethod
    def get_by_id(db: Session, hospital_id: UUID) -> Optional[Hospital]:
        return db.query(Hospital).filter(Hospital.id == hospital_id).first()

    @staticmethod
    def get_by_name(db: Session, name: str) -> Optional[Hospital]:
        return db.query(Hospital).filter(Hospital.name == name).first()

    @staticmethod
    def list_all(db: Session) -> List[Hospital]:
        return db.query(Hospital).all()

    @staticmethod
    def delete(db: Session, hospital_id: UUID) -> bool:
        db_hospital = db.query(Hospital).filter(Hospital.id == hospital_id).first()
        if db_hospital:
            db.delete(db_hospital)
            db.commit()
            return True
        return False


class AccessPointRepository:
    @staticmethod
    def create(db: Session, hospital_id: UUID, bssid: str, floor: int, ssid: Optional[str] = None, 
               x: Optional[float] = None, y: Optional[float] = None, is_active: bool = True) -> AccessPoint:
        db_ap = AccessPoint(
            hospital_id=hospital_id,
            bssid=bssid.upper(),
            ssid=ssid,
            floor=floor,
            x=x,
            y=y,
            is_active=is_active
        )
        db.add(db_ap)
        db.commit()
        db.refresh(db_ap)
        return db_ap

    @staticmethod
    def get_by_bssid(db: Session, hospital_id: UUID, bssid: str) -> Optional[AccessPoint]:
        return db.query(AccessPoint).filter(
            and_(AccessPoint.hospital_id == hospital_id, AccessPoint.bssid == bssid.upper())
        ).first()

    @staticmethod
    def list_by_hospital(db: Session, hospital_id: UUID) -> List[AccessPoint]:
        return db.query(AccessPoint).filter(AccessPoint.hospital_id == hospital_id).all()

    @staticmethod
    def update(db: Session, ap_id: UUID, **kwargs) -> Optional[AccessPoint]:
        db_ap = db.query(AccessPoint).filter(AccessPoint.id == ap_id).first()
        if db_ap:
            if "bssid" in kwargs:
                kwargs["bssid"] = kwargs["bssid"].upper()
            for key, value in kwargs.items():
                if hasattr(db_ap, key):
                    setattr(db_ap, key, value)
            db.commit()
            db.refresh(db_ap)
        return db_ap

    @staticmethod
    def delete(db: Session, ap_id: UUID) -> bool:
        db_ap = db.query(AccessPoint).filter(AccessPoint.id == ap_id).first()
        if db_ap:
            db.delete(db_ap)
            db.commit()
            return True
        return False


class FingerprintRepository:
    @staticmethod
    def create(db: Session, hospital_id: UUID, floor: int, x: float, y: float, 
               wifi_measurements: List[dict]) -> Fingerprint:
        # Create the fingerprint metadata
        db_fp = Fingerprint(
            hospital_id=hospital_id,
            floor=floor,
            x=x,
            y=y
        )
        db.add(db_fp)
        db.flush()  # Get fingerprint ID before committing measurements

        # Create measurements
        for meas in wifi_measurements:
            db_meas = FingerprintMeasurement(
                fingerprint_id=db_fp.id,
                bssid=meas["bssid"].upper(),
                rssi=meas["rssi"]
            )
            db.add(db_meas)

        db.commit()
        db.refresh(db_fp)
        return db_fp

    @staticmethod
    def get_by_id(db: Session, fp_id: UUID) -> Optional[Fingerprint]:
        return db.query(Fingerprint).filter(Fingerprint.id == fp_id).first()

    @staticmethod
    def list_by_hospital(db: Session, hospital_id: UUID) -> List[Fingerprint]:
        return db.query(Fingerprint).filter(Fingerprint.hospital_id == hospital_id).all()

    @staticmethod
    def list_by_floor(db: Session, hospital_id: UUID, floor: int) -> List[Fingerprint]:
        return db.query(Fingerprint).filter(
            and_(Fingerprint.hospital_id == hospital_id, Fingerprint.floor == floor)
        ).all()

    @staticmethod
    def delete(db: Session, fp_id: UUID) -> bool:
        db_fp = db.query(Fingerprint).filter(Fingerprint.id == fp_id).first()
        if db_fp:
            db.delete(db_fp)
            db.commit()
            return True
        return False


class DeviceRepository:
    @staticmethod
    def get_or_create(db: Session, device_id: str, hospital_id: UUID, name: Optional[str] = None) -> Device:
        db_device = db.query(Device).filter(Device.id == device_id).first()
        if not db_device:
            db_device = Device(id=device_id, hospital_id=hospital_id, name=name)
            db.add(db_device)
            db.commit()
            db.refresh(db_device)
        elif name:
            db_device.name = name
            db.commit()
            db.refresh(db_device)
        return db_device

    @staticmethod
    def get_by_id(db: Session, device_id: str) -> Optional[Device]:
        return db.query(Device).filter(Device.id == device_id).first()

    @staticmethod
    def list_by_hospital(db: Session, hospital_id: UUID) -> List[Device]:
        return db.query(Device).filter(Device.hospital_id == hospital_id).all()


class LocationHistoryRepository:
    @staticmethod
    def create(db: Session, device_id: str, hospital_id: UUID, x: float, y: float, 
               floor: int, confidence: float, algorithm: str, timestamp: datetime) -> LocationHistory:
        db_history = LocationHistory(
            device_id=device_id,
            hospital_id=hospital_id,
            x=x,
            y=y,
            floor=floor,
            confidence=confidence,
            algorithm=algorithm,
            timestamp=timestamp
        )
        db.add(db_history)
        db.commit()
        db.refresh(db_history)
        return db_history

    @staticmethod
    def get_device_history(db: Session, device_id: str, limit: int = 100) -> List[LocationHistory]:
        return db.query(LocationHistory).filter(
            LocationHistory.device_id == device_id
        ).order_by(LocationHistory.timestamp.desc()).limit(limit).all()
