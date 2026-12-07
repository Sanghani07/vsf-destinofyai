import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, String, Integer, Float, Boolean, DateTime, ForeignKey, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.database.session import Base

def utc_now() -> datetime:
    return datetime.now(timezone.utc)

class Hospital(Base):
    __tablename__ = "hospitals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String, unique=True, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    # Relationships
    access_points = relationship("AccessPoint", back_populates="hospital", cascade="all, delete-orphan")
    fingerprints = relationship("Fingerprint", back_populates="hospital", cascade="all, delete-orphan")
    devices = relationship("Device", back_populates="hospital", cascade="all, delete-orphan")
    location_history = relationship("LocationHistory", back_populates="hospital", cascade="all, delete-orphan")


class AccessPoint(Base):
    __tablename__ = "access_points"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    hospital_id = Column(UUID(as_uuid=True), ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False, index=True)
    bssid = Column(String, nullable=False, index=True)  # MAC address, normalized
    ssid = Column(String, nullable=True)
    floor = Column(Integer, nullable=False, index=True)
    x = Column(Float, nullable=True)
    y = Column(Float, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    # Relationships
    hospital = relationship("Hospital", back_populates="access_points")

    # BSSID must be unique within a hospital
    __table_args__ = (
        UniqueConstraint("hospital_id", "bssid", name="uq_hospital_bssid"),
    )


class Fingerprint(Base):
    __tablename__ = "fingerprints"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    hospital_id = Column(UUID(as_uuid=True), ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False, index=True)
    floor = Column(Integer, nullable=False, index=True)
    x = Column(Float, nullable=False)
    y = Column(Float, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    # Relationships
    hospital = relationship("Hospital", back_populates="fingerprints")
    measurements = relationship("FingerprintMeasurement", back_populates="fingerprint", cascade="all, delete-orphan")


class FingerprintMeasurement(Base):
    __tablename__ = "fingerprint_measurements"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    fingerprint_id = Column(UUID(as_uuid=True), ForeignKey("fingerprints.id", ondelete="CASCADE"), nullable=False, index=True)
    bssid = Column(String, nullable=False, index=True)  # Normalized BSSID
    rssi = Column(Integer, nullable=False)

    # Relationships
    fingerprint = relationship("Fingerprint", back_populates="measurements")


class Device(Base):
    __tablename__ = "devices"

    id = Column(String, primary_key=True, index=True)  # Client device_id
    hospital_id = Column(UUID(as_uuid=True), ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    # Relationships
    hospital = relationship("Hospital", back_populates="devices")


class LocationHistory(Base):
    __tablename__ = "location_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    device_id = Column(String, index=True, nullable=False)
    hospital_id = Column(UUID(as_uuid=True), ForeignKey("hospitals.id", ondelete="CASCADE"), nullable=False, index=True)
    x = Column(Float, nullable=False)
    y = Column(Float, nullable=False)
    floor = Column(Integer, nullable=False, index=True)
    confidence = Column(Float, nullable=False)
    algorithm = Column(String, nullable=False)
    timestamp = Column(DateTime(timezone=True), index=True, nullable=False)

    # Relationships
    hospital = relationship("Hospital", back_populates="location_history")
