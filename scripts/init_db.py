import sys
import os

# Ensure app is on path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app.database.session import engine, Base
from app.database.models import Hospital, AccessPoint, Fingerprint, FingerprintMeasurement, Device, LocationHistory

def main():
    print("Initializing database tables...")
    Base.metadata.create_all(bind=engine)
    print("Database tables initialized successfully.")

if __name__ == "__main__":
    main()
