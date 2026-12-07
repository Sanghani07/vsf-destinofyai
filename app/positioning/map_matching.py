import numpy as np
from typing import List, Dict, Tuple, Any, Optional
from app.core.logging import logger

def is_point_in_polygon(x: float, y: float, polygon: List[Tuple[float, float]]) -> bool:
    """Ray-casting algorithm to test if (x, y) is inside a polygon."""
    n = len(polygon)
    inside = False
    p1x, p1y = polygon[0]
    for i in range(n + 1):
        p2x, p2y = polygon[i % n]
        if y > min(p1y, p2y):
            if y <= max(p1y, p2y):
                if x <= max(p1x, p2x):
                    if p1y != p2y:
                        xinters = (y - p1y) * (p2x - p1x) / (p2y - p1y) + p1x
                    if p1x == p2x or x <= xinters:
                        inside = not inside
        p1x, p1y = p2x, p2y
    return inside

def match_position_to_map(
    x: float,
    y: float,
    floor: int,
    building_name: str = "Destinofy Hospital",
    confidence: float = 0.5,
    matched_aps_count: int = 3,
    locations_list: Optional[List[Dict[str, Any]]] = None,
    corridors_list: Optional[List[Dict[str, Any]]] = None
) -> Dict[str, Any]:
    """
    Compares (x, y) coordinates against map geometry to determine:
    - Building, Floor
    - Accuracy radius in meters
    - Containing/nearest room and distance
    - Corridor / Zone
    - Nearest navigation node
    - Confidence state message
    """
    # 1. Calculate accuracy radius (meters)
    # Higher confidence & more matching APs -> smaller accuracy radius
    base_accuracy = 8.0 * (1.0 - (0.7 * confidence))
    ap_bonus = max(0.5, 1.0 - (matched_aps_count * 0.08))
    accuracy_meters = round(max(1.5, min(15.0, base_accuracy * ap_bonus)), 1)

    nearest_room_name = "Unknown Room"
    nearest_room_dist = 999.0
    containing_room = None
    nearest_node_id = None
    nearest_node_dist = 999.0

    if locations_list:
        for loc in locations_list:
            loc_x = loc.get("x", 0.0)
            loc_y = loc.get("y", 0.0)
            dist = float(np.sqrt((x - loc_x)**2 + (y - loc_y)**2))

            # Polygon check if polygon provided
            poly = loc.get("polygon")
            if poly and is_point_in_polygon(x, y, poly):
                containing_room = loc.get("name", "Room")

            if dist < nearest_room_dist:
                nearest_room_dist = dist
                nearest_room_name = loc.get("name", "Room")

            if dist < nearest_node_dist:
                nearest_node_dist = dist
                nearest_node_id = loc.get("id") or loc.get("locationId")

    # 2. Corridor zone matching
    corridor_zone = f"Floor {floor} Hallway"
    if x < 25.0:
        corridor_zone = f"Floor {floor} West Corridor"
    elif x > 38.0:
        corridor_zone = f"Floor {floor} East Corridor"
    else:
        corridor_zone = f"Floor {floor} Central Corridor"

    # 3. Status Message based on confidence thresholds
    if confidence >= 0.75:
        status_message = f"You are near {nearest_room_name}"
        confidence_level = "HIGH"
    elif confidence >= 0.45:
        status_message = f"Estimated location: {corridor_zone}"
        confidence_level = "MEDIUM"
    else:
        status_message = "Improving indoor location accuracy…"
        confidence_level = "LOW"

    return {
        "building": building_name,
        "floor": floor,
        "x": round(x, 2),
        "y": round(y, 2),
        "accuracyMeters": accuracy_meters,
        "confidence": round(confidence, 2),
        "confidenceLevel": confidence_level,
        "statusMessage": status_message,
        "containingRoom": containing_room,
        "nearestRoom": nearest_room_name,
        "distanceToNearestRoomMeters": round(nearest_room_dist, 1) if nearest_room_dist < 999 else None,
        "corridorZone": corridor_zone,
        "nearestNodeId": nearest_node_id
    }
