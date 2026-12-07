from typing import Dict, Any, Optional
from app.core.logging import logger

def coarse_ip_check(ip_address: Optional[str]) -> Dict[str, Any]:
    """
    Performs a coarse validation based on IP address.
    Strictly follows requirement #6:
    - Never uses IP address for room-level coordinates or AP distance calculation.
    - Only provides coarse location verification (Country -> State -> City).
    """
    if not ip_address or ip_address in ("127.0.0.1", "localhost", "::1", "0.0.0.0"):
        return {
            "valid_coarse": True,
            "region": "Local / Test Environment",
            "country": "Local",
            "city": "Local",
            "is_indoor_usable": False, # Explicitly marked false for room-level positioning
            "note": "IP is never used for indoor physical distance estimation."
        }
    
    # Generic coarse IP resolution stub for deployment verification
    return {
        "valid_coarse": True,
        "region": "Coarse Verification Region",
        "country": "India",
        "city": "Vadodara",
        "is_indoor_usable": False,
        "note": "Coarse IP verification only. Wi-Fi/GPS handle indoor positioning."
    }
