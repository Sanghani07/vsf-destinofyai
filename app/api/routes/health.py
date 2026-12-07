from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.database.session import get_db
from app.cache.redis import RedisManager

router = APIRouter()

@router.get("/health", status_code=status.HTTP_200_OK)
def get_health():
    """Liveness check to verify the service is running."""
    return {"status": "OK", "timestamp": "2026-07-18T10:30:12Z"}  # Example timestamp or current time


@router.get("/ready", status_code=status.HTTP_200_OK)
def get_readiness(db: Session = Depends(get_db)):
    """Readiness check to verify DB and Redis dependencies are accessible."""
    db_healthy = False
    redis_healthy = False

    # Check database
    try:
        db.execute(text("SELECT 1"))
        db_healthy = True
    except Exception:
        db_healthy = False

    # Check Redis
    redis_healthy = RedisManager.is_healthy()

    if not db_healthy or not redis_healthy:
        # We can return HTTP 503 Service Unavailable
        from fastapi import HTTPException
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "status": "UNHEALTHY",
                "database": "UP" if db_healthy else "DOWN",
                "redis": "UP" if redis_healthy else "DOWN"
            }
        )

    return {
        "status": "HEALTHY",
        "database": "UP",
        "redis": "UP"
    }
