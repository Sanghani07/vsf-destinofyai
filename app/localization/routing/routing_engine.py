from typing import List, Tuple, Dict, Any, Optional
from pydantic import BaseModel
from sqlalchemy.orm import Session
from app.positioning.routing import calculate_dijkstra_path

class RouteWayPoint(BaseModel):
    x: float
    y: float
    floor: int
    location_id: Optional[str] = None
    node_type: str = "CORRIDOR"  # "CORRIDOR", "ROOM", "LIFT", "STAIRS", "ENTRANCE"

class RoutingRequest(BaseModel):
    hospital_id: str
    start_x: float
    start_y: float
    start_floor: int
    end_x: float
    end_y: float
    end_floor: int
    routing_mode: str = "DIJKSTRA"  # "DIJKSTRA", "A_STAR", "ACCESSIBLE_WHEELCHAIR", "EMERGENCY"

class RoutingResponse(BaseModel):
    waypoints: List[RouteWayPoint]
    total_distance_m: float
    estimated_minutes: float
    algorithm: str

class RoutingEngine:
    """
    RoutingEngine Abstraction.
    Wraps existing Dijkstra algorithm while providing future-ready interfaces for
    A*, Dynamic Routing, Emergency Routing, and Wheelchair/Accessible Routing.
    """
    def __init__(self):
        pass

    def compute_route(
        self,
        db: Session,
        request: RoutingRequest
    ) -> RoutingResponse:
        # Existing Dijkstra implementation maintained for 100% backward compatibility
        path_tuples, total_dist = calculate_dijkstra_path(
            db=db,
            hospital_id=request.hospital_id,
            start=(request.start_x, request.start_y, request.start_floor),
            end=(request.end_x, request.end_y, request.end_floor)
        )

        waypoints = []
        for pt in path_tuples:
            waypoints.append(RouteWayPoint(
                x=pt[0],
                y=pt[1],
                floor=pt[2],
                node_type="CORRIDOR"
            ))

        est_minutes = round(total_dist / (1.2 * 60.0), 1)  # 1.2 m/s average walking speed

        return RoutingResponse(
            waypoints=waypoints,
            total_distance_m=round(total_dist, 2),
            estimated_minutes=est_minutes,
            algorithm=request.routing_mode.lower()
        )
