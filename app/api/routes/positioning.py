from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.api.deps import get_db, verify_api_key
from app.schemas.positioning import WifiScanRequest, LocationResponse, RouteRequest, RouteResponse, RoutePoint
from app.services.positioning_service import PositioningService
from app.core.exceptions import DestinofyException
from app.positioning.routing import calculate_dijkstra_path

router = APIRouter(dependencies=[Depends(verify_api_key)])

@router.post("/update", response_model=LocationResponse, status_code=status.HTTP_200_OK)
async def update_device_location(
    scan: WifiScanRequest,
    filter_type: str = "kalman",
    db: Session = Depends(get_db)
):
    """
    Submits a Wi-Fi scan for a device and returns the estimated, smoothed indoor location.
    
    Arguments:
        scan: WifiScanRequest payload containing BSSID RSSIs
        filter_type: "kalman" (default) or "ema" or "none"
    """
    try:
        response = await PositioningService.process_wifi_scan(
            db=db,
            scan=scan,
            filter_type=filter_type
        )
        return response
    except DestinofyException as e:
        raise e

@router.post("/route", response_model=RouteResponse, status_code=status.HTTP_200_OK)
def get_shortest_path(
    req: RouteRequest,
    db: Session = Depends(get_db)
):
    """
    Calculates the shortest indoor path between start and end coordinates using Dijkstra's algorithm.
    """
    try:
        path_tuples, total_dist = calculate_dijkstra_path(
            db=db,
            hospital_id=req.hospital_id,
            start=(req.start.x, req.start.y, req.start.floor),
            end=(req.end.x, req.end.y, req.end.floor)
        )
        
        path_points = [
            RoutePoint(x=pt[0], y=pt[1], floor=pt[2])
            for pt in path_tuples
        ]
        return RouteResponse(path=path_points, total_distance=total_dist)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Routing error: {str(e)}"
        )
