from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse, HTMLResponse, FileResponse
import os
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
import uvicorn
import time

from app.core.config import settings
from app.core.logging import logger, setup_logging
from app.core.exceptions import DestinofyException, LowConfidenceException
from app.api.routes import health, hospitals, access_points, fingerprints, devices, positioning
from app.api.websocket import location_stream

# Initialize logger
setup_logging()

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="Production-Ready Python Wi-Fi Indoor Real-Time Positioning Engine for Hospital Settings",
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    docs_url=f"{settings.API_V1_STR}/docs",
    redoc_url=f"{settings.API_V1_STR}/redoc"
)

# CORS middleware config
if settings.ALLOWED_HOSTS == "*":
    allow_origins = ["*"]
else:
    allow_origins = settings.ALLOWED_HOSTS if isinstance(settings.ALLOWED_HOSTS, list) else [settings.ALLOWED_HOSTS]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Trusted hosts to prevent HTTP Host Header attacks
app.add_middleware(
    TrustedHostMiddleware, 
    allowed_hosts=["*"]
)

# Custom exception handler for standard DestinofyException
@app.exception_handler(DestinofyException)
async def destinofy_exception_handler(request: Request, exc: DestinofyException):
    logger.warning(f"API Error - Code: {exc.error_code}, Message: {exc.detail}")
    
    # Custom response formatting for LowConfidenceException as requested
    if isinstance(exc, LowConfidenceException):
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "status": "LOW_CONFIDENCE",
                "position": exc.position,
                "confidence": exc.detail.get("confidence") if isinstance(exc.detail, dict) else 0.0,
                "message": exc.detail.get("message") if isinstance(exc.detail, dict) else exc.detail
            }
        )
        
    return JSONResponse(
        status_code=exc.status_code,
        content=exc.detail
    )

# Generic exception handler to avoid exposing stack traces in production
@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    logger.critical(f"Unhandled system error: {exc}", exc_info=True)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "error_code": "INTERNAL_SERVER_ERROR",
            "message": "An unexpected error occurred. Please contact the administrator."
        }
    )

# Custom middleware to calculate processing times and log requests
@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    start_time = time.time()
    response = await call_next(request)
    process_time = time.time() - start_time
    response.headers["X-Process-Time"] = str(process_time)
    return response

# Root API Endpoint
@app.get("/", tags=["API Info"])
async def root_api_info():
    """Returns Python Positioning Engine API status info."""
    return JSONResponse(
        status_code=200,
        content={
            "service": "Destinofy Python Indoor Positioning Engine",
            "version": settings.VERSION,
            "status": "ONLINE",
            "docs": f"{settings.API_V1_STR}/docs",
            "websocket": f"{settings.API_V1_STR}/ws/location/{{device_id}}"
        }
    )

@app.get("/map-image", tags=["Dashboard UI"])
async def get_map_image():
    """Serves the generated hospital blueprint floor plan image."""
    image_path = os.path.join(os.path.dirname(__file__), "templates", "hospital_floor_plan.jpg")
    if os.path.exists(image_path):
        return FileResponse(image_path)
    return JSONResponse(status_code=404, content={"message": "Map image not found"})

# Root health check endpoints
from app.api.routes import health, hospitals, access_points, fingerprints, devices, positioning, localization

app.include_router(health.router, prefix="", tags=["System Health"])

# API Route registrations
app.include_router(hospitals.router, prefix=f"{settings.API_V1_STR}/hospitals", tags=["Hospitals CRUD"])
app.include_router(access_points.router, prefix=f"{settings.API_V1_STR}/access-points", tags=["Access Points CRUD"])
app.include_router(fingerprints.router, prefix=f"{settings.API_V1_STR}/fingerprints", tags=["Fingerprints calibration"])
app.include_router(devices.router, prefix=f"{settings.API_V1_STR}/devices", tags=["Devices & History"])
app.include_router(positioning.router, prefix=f"{settings.API_V1_STR}/location", tags=["Positioning Engine"])
app.include_router(localization.router, prefix=f"{settings.API_V1_STR}/localization", tags=["Enterprise IPS Localization"])

# WebSocket Route registration
app.include_router(location_stream.router, prefix=f"{settings.API_V1_STR}/ws", tags=["Real-time Location Stream"])


if __name__ == "__main__":
    uvicorn.run(
        "app.main:app", 
        host=settings.HOST, 
        port=settings.PORT, 
        reload=settings.DEBUG
    )
