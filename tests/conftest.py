import pytest
from typing import Generator
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

# Ensure app is on path
import sys
import os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app.database.session import Base, get_db
from app.main import app
from app.cache.redis import RedisManager
from app.database.repositories import HospitalRepository, AccessPointRepository, FingerprintRepository

# Use SQLite in-memory database for testing
SQLALCHEMY_DATABASE_URL = "sqlite:///:memory:"

engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"check_same_thread": False}
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

@pytest.fixture(scope="function")
def db() -> Generator:
    # Create tables
    Base.metadata.create_all(bind=engine)
    
    connection = engine.connect()
    transaction = connection.begin()
    session = TestingSessionLocal(bind=connection)
    
    yield session
    
    session.close()
    transaction.rollback()
    connection.close()
    Base.metadata.drop_all(bind=engine)


@pytest.fixture(scope="function")
def client(db) -> Generator:
    # Override get_db dependency
    def override_get_db():
        try:
            yield db
        finally:
            pass
            
    app.dependency_overrides[get_db] = override_get_db
    
    # Invalidate and clear Redis manager fallback
    RedisManager._fallback_db.clear()
    
    with TestClient(app) as c:
        yield c
        
    app.dependency_overrides.clear()


@pytest.fixture(scope="function")
def seeded_data(db):
    """Seed a hospital, access points and some basic fingerprints for testing."""
    # 1. Create Hospital
    hospital = HospitalRepository.create(db, "Test Hospital")
    
    # 2. Register Access Points
    ap1 = AccessPointRepository.create(db, hospital.id, "11:22:33:44:55:01", floor=1, ssid="TEST_AP1", x=10.0, y=10.0)
    ap2 = AccessPointRepository.create(db, hospital.id, "11:22:33:44:55:02", floor=1, ssid="TEST_AP2", x=30.0, y=30.0)
    ap3 = AccessPointRepository.create(db, hospital.id, "11:22:33:44:55:03", floor=2, ssid="TEST_AP3", x=20.0, y=20.0)

    # 3. Create Fingerprints
    # Coordinate (10, 10) on Floor 1
    fp1 = FingerprintRepository.create(
        db, hospital.id, floor=1, x=10.0, y=10.0,
        wifi_measurements=[
            {"bssid": "11:22:33:44:55:01", "rssi": -40},
            {"bssid": "11:22:33:44:55:02", "rssi": -70}
        ]
    )
    # Coordinate (30, 30) on Floor 1
    fp2 = FingerprintRepository.create(
        db, hospital.id, floor=1, x=30.0, y=30.0,
        wifi_measurements=[
            {"bssid": "11:22:33:44:55:01", "rssi": -75},
            {"bssid": "11:22:33:44:55:02", "rssi": -42}
        ]
    )
    # Coordinate (20, 20) on Floor 2
    fp3 = FingerprintRepository.create(
        db, hospital.id, floor=2, x=20.0, y=20.0,
        wifi_measurements=[
            {"bssid": "11:22:33:44:55:03", "rssi": -45}
        ]
    )

    db.commit()
    
    return {
        "hospital": hospital,
        "aps": [ap1, ap2, ap3],
        "fingerprints": [fp1, fp2, fp3]
    }


@pytest.fixture(scope="function", autouse=True)
def mock_redis_health(monkeypatch):
    """Automatically mock Redis health checks to return True for all tests."""
    monkeypatch.setattr(RedisManager, "is_healthy", lambda: True)
