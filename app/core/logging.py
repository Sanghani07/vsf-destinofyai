import logging
import time
import json
import sys
from typing import Any, Dict
from app.core.config import settings

# Configure basic logging to output structured logs
class StructuredFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        log_data: Dict[str, Any] = {
            "timestamp": self.formatTime(record, self.datefmt),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        # Include extra dictionary properties passed to the log call
        if hasattr(record, "extra_info") and isinstance(record.extra_info, dict): # type: ignore
            log_data.update(record.extra_info) # type: ignore
        
        # Include any specific fields attached to record itself
        for field in ["request_id", "device_id", "hospital_id", "processing_time_ms", 
                     "number_of_access_points", "matching_access_points", 
                     "algorithm", "confidence", "estimated_floor"]:
            if hasattr(record, field):
                log_data[field] = getattr(record, field)

        if record.exc_info:
            log_data["exception"] = self.formatException(record.exc_info)
            
        return json.dumps(log_data)


def setup_logging() -> None:
    logger = logging.getLogger()
    logger.setLevel(logging.DEBUG if settings.DEBUG else logging.INFO)
    
    # Remove existing handlers
    for handler in logger.handlers[:]:
        logger.removeHandler(handler)

    # Console handler
    handler = logging.StreamHandler(sys.stdout)
    formatter = StructuredFormatter(datefmt="%Y-%m-%dT%H:%M:%SZ")
    handler.setFormatter(formatter)
    logger.addHandler(handler)

    # Disable generic uvicorn access formatter to avoid double printing logs, 
    # but still let uvicorn print to stdout
    logging.getLogger("uvicorn.access").handlers = []
    logging.getLogger("uvicorn").handlers = []


setup_logging()
logger = logging.getLogger("destinofy")
