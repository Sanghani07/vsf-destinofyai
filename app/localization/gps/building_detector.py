import math
from typing import Optional, Dict, Any, Tuple
from pydantic import BaseModel

class GeofenceRegion(BaseModel):
    hospital_id: str
    hospital_name: str
    center_lat: float
    center_lon: float
    radius_meters: float = 200.0
    entrance_nodes: Dict[str, Tuple[float, float]] = {}  # entrance_name -> (x_m, y_m)
    network_subnets: list[str] = []  # Subnets used for Campus/Building identification only

class GPSPosition(BaseModel):
    latitude: float
    longitude: float
    accuracy_m: float
    altitude_m: Optional[float] = None
    timestamp: float

class BuildingDetectionResult(BaseModel):
    in_campus: bool
    hospital_id: Optional[str] = None
    hospital_name: Optional[str] = None
    distance_to_center_m: float = 99999.0
    mode: str = "OUTDOOR_GPS"  # "OUTDOOR_GPS", "TRANSITION", "INDOOR_IPS"
    suggested_entrance: Optional[str] = None
    entrance_x_m: Optional[float] = None
    entrance_y_m: Optional[float] = None

def haversine_distance(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate the great circle distance in meters between two points on the earth."""
    R = 6371000.0  # Earth radius in meters
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = math.sin(delta_phi / 2.0)**2 + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2.0)**2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return R * c

class GPSBuildingDetector:
    """
    GPS & Campus Detection Module.
    Detects outdoor position, campus/building entrance, and triggers automatic mode switching.
    Note: IP addresses are used ONLY for campus/building identification, never for room positioning.
    """
    def __init__(self):
        self.known_regions: Dict[str, GeofenceRegion] = {}

    def register_region(self, region: GeofenceRegion):
        self.known_regions[region.hospital_id] = region

    def detect(self, gps: Optional[GPSPosition], client_ip: Optional[str] = None) -> BuildingDetectionResult:
        if not gps:
            # Fallback campus detection via Network/IP Identification (Building level only!)
            if client_ip:
                for region in self.known_regions.values():
                    for subnet in region.network_subnets:
                        if client_ip.startswith(subnet):
                            return BuildingDetectionResult(
                                in_campus=True,
                                hospital_id=region.hospital_id,
                                hospital_name=region.hospital_name,
                                distance_to_center_m=0.0,
                                mode="INDOOR_IPS",
                                suggested_entrance="Main Entrance"
                            )
            return BuildingDetectionResult(in_campus=False, mode="OUTDOOR_GPS")

        best_match: Optional[GeofenceRegion] = None
        min_dist = float("inf")

        for region in self.known_regions.values():
            dist = haversine_distance(gps.latitude, gps.longitude, region.center_lat, region.center_lon)
            if dist < min_dist:
                min_dist = dist
                best_match = region

        if best_match and min_dist <= best_match.radius_meters:
            # Transition threshold: high GPS accuracy (< 15m) near entrance triggers INDOOR_IPS switch
            mode = "INDOOR_IPS" if gps.accuracy_m > 12.0 or min_dist <= 80.0 else "TRANSITION"
            entrance_name = list(best_match.entrance_nodes.keys())[0] if best_match.entrance_nodes else "Main Gate"
            entrance_coords = best_match.entrance_nodes.get(entrance_name, (28.0, 24.0))

            return BuildingDetectionResult(
                in_campus=True,
                hospital_id=best_match.hospital_id,
                hospital_name=best_match.hospital_name,
                distance_to_center_m=round(min_dist, 2),
                mode=mode,
                suggested_entrance=entrance_name,
                entrance_x_m=entrance_coords[0],
                entrance_y_m=entrance_coords[1]
            )

        return BuildingDetectionResult(
            in_campus=False,
            distance_to_center_m=round(min_dist, 2) if min_dist != float("inf") else 99999.0,
            mode="OUTDOOR_GPS"
        )
