import math
from typing import Optional, Dict, Any
from pydantic import BaseModel

class IMUPayload(BaseModel):
    acc_x: float = 0.0
    acc_y: float = 0.0
    acc_z: float = 0.0
    gyro_x: float = 0.0
    gyro_y: float = 0.0
    gyro_z: float = 0.0
    mag_x: Optional[float] = None
    mag_y: Optional[float] = None
    mag_z: Optional[float] = None
    pressure_hpa: Optional[float] = None
    heading_deg: Optional[float] = None
    timestamp: float = 0.0

class IMUState(BaseModel):
    pitch_deg: float = 0.0
    roll_deg: float = 0.0
    yaw_heading_deg: float = 0.0
    acc_magnitude: float = 0.0
    altitude_m: Optional[float] = None
    is_moving: bool = False
    movement_type: str = "STATIONARY"  # "STATIONARY", "WALKING", "RUNNING", "ELEVATOR"

class IMUSensorProcessor:
    """
    IMU Sensor Processing Module.
    Reads Accelerometer, Gyroscope, Magnetometer, and Barometer inputs.
    Provides orientation, pitch, roll, heading, motion state, and barometer altitude.
    """
    def __init__(self, baseline_pressure_hpa: float = 1013.25):
        self.baseline_pressure = baseline_pressure_hpa
        self.last_heading = 0.0

    def process(self, imu: IMUPayload) -> IMUState:
        # Calculate Accelerometer 3D magnitude (excluding baseline 9.81m/s^2)
        acc_raw_mag = math.sqrt(imu.acc_x**2 + imu.acc_y**2 + imu.acc_z**2)
        acc_net_mag = abs(acc_raw_mag - 9.81)

        # Pitch & Roll estimation from Accelerometer
        pitch = math.degrees(math.atan2(imu.acc_y, math.sqrt(imu.acc_x**2 + imu.acc_z**2)))
        roll = math.degrees(math.atan2(-imu.acc_x, imu.acc_z))

        # Heading (Yaw) determination: use explicit device compass if available, else magnetometer tilt-compensated heading
        heading = self.last_heading
        if imu.heading_deg is not None:
            heading = imu.heading_deg % 360.0
        elif imu.mag_x is not None and imu.mag_y is not None:
            # Tilt-compensated compass heading
            pitch_rad = math.radians(pitch)
            roll_rad = math.radians(roll)
            mx = imu.mag_x * math.cos(pitch_rad) + imu.mag_z * math.sin(pitch_rad)
            my = imu.mag_x * math.sin(roll_rad) * math.sin(pitch_rad) + imu.mag_y * math.cos(roll_rad) - imu.mag_z * math.sin(roll_rad) * math.cos(pitch_rad)
            heading = (math.degrees(math.atan2(-my, mx)) + 360.0) % 360.0

        self.last_heading = heading

        # Barometer Altitude Calculation: Hypsometric formula
        altitude = None
        if imu.pressure_hpa and imu.pressure_hpa > 300.0:
            altitude = 44330.0 * (1.0 - (imu.pressure_hpa / self.baseline_pressure) ** (1.0 / 5.255))

        # Motion State Classifier
        is_moving = acc_net_mag > 0.4
        movement_type = "STATIONARY"
        if acc_net_mag > 3.0:
            movement_type = "RUNNING"
        elif acc_net_mag > 0.45:
            movement_type = "WALKING"

        return IMUState(
            pitch_deg=round(pitch, 2),
            roll_deg=round(roll, 2),
            yaw_heading_deg=round(heading, 2),
            acc_magnitude=round(acc_net_mag, 3),
            altitude_m=round(altitude, 2) if altitude is not None else None,
            is_moving=is_moving,
            movement_type=movement_type
        )
