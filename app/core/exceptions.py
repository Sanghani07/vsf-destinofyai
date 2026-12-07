from fastapi import HTTPException, status

class DestinofyException(HTTPException):
    def __init__(
        self,
        status_code: int,
        error_code: str,
        detail: str,
    ):
        super().__init__(status_code=status_code, detail={"error_code": error_code, "message": detail})
        self.error_code = error_code
        self.message = detail


class InvalidWifiScanException(DestinofyException):
    def __init__(self, detail: str = "Invalid Wi-Fi scan payload or measurements"):
        super().__init__(
            status_code=status.HTTP_400_BAD_REQUEST,
            error_code="INVALID_WIFI_SCAN",
            detail=detail
        )


class HospitalNotFoundException(DestinofyException):
    def __init__(self, hospital_id: str):
        super().__init__(
            status_code=status.HTTP_404_NOT_FOUND,
            error_code="HOSPITAL_NOT_FOUND",
            detail=f"Hospital with ID {hospital_id} was not found"
        )


class InsufficientWifiDataException(DestinofyException):
    def __init__(self, detail: str = "Scan contains insufficient access points to determine position"):
        super().__init__(
            status_code=status.HTTP_400_BAD_REQUEST,
            error_code="INSUFFICIENT_WIFI_DATA",
            detail=detail
        )


class NoFingerprintDataException(DestinofyException):
    def __init__(self, detail: str = "No calibration fingerprints found for this hospital"):
        super().__init__(
            status_code=status.HTTP_404_NOT_FOUND,
            error_code="NO_FINGERPRINT_DATA",
            detail=detail
        )


class LowConfidenceException(DestinofyException):
    def __init__(self, confidence: float, position: dict):
        super().__init__(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            error_code="LOW_CONFIDENCE",
            detail=f"Estimated position has low confidence ({confidence:.2f})"
        )
        self.position = position


class PositioningFailedException(DestinofyException):
    def __init__(self, detail: str = "Positioning engine failed to calculate location"):
        super().__init__(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            error_code="POSITIONING_FAILED",
            detail=detail
        )


class InvalidRssiException(DestinofyException):
    def __init__(self, detail: str = "Provided RSSI is invalid. Must be between -100 and -10 dBm"):
        super().__init__(
            status_code=status.HTTP_400_BAD_REQUEST,
            error_code="INVALID_RSSI",
            detail=detail
        )
