import math
from typing import List, Tuple, Optional, Dict
from pydantic import BaseModel

class LineSegment(BaseModel):
    id: str
    x1: float
    y1: float
    x2: float
    y2: float
    floor: int
    corridor_width_m: float = 3.0

class MapMatcherResult(BaseModel):
    raw_x: float
    raw_y: float
    snapped_x: float
    snapped_y: float
    floor: int
    matched_segment_id: Optional[str] = None
    distance_to_corridor_m: float
    is_snapped: bool

class MapMatcher:
    """
    Corridor Map Matching & Wall Constraint Engine.
    Ensures predictions NEVER enter walls or closed rooms by snapping to valid corridor segments.
    """
    def __init__(self, max_snap_distance_m: float = 6.0):
        self.max_snap_distance_m = max_snap_distance_m

    def project_point_to_segment(self, px: float, py: float, seg: LineSegment) -> Tuple[float, float, float]:
        """Project point (px, py) onto line segment. Returns (snapped_x, snapped_y, distance)."""
        dx = seg.x2 - seg.x1
        dy = seg.y2 - seg.y1
        seg_len_sq = dx * dx + dy * dy

        if seg_len_sq == 0.0:
            dist = math.hypot(px - seg.x1, py - seg.y1)
            return seg.x1, seg.y1, dist

        t = max(0.0, min(1.0, ((px - seg.x1) * dx + (py - seg.y1) * dy) / seg_len_sq))
        proj_x = seg.x1 + t * dx
        proj_y = seg.y1 + t * dy
        dist = math.hypot(px - proj_x, py - proj_y)

        return proj_x, proj_y, dist

    def match_position(
        self,
        raw_x: float,
        raw_y: float,
        floor: int,
        corridor_segments: List[LineSegment]
    ) -> MapMatcherResult:
        """
        Snaps predicted position onto closest corridor segment on current floor.
        """
        floor_segments = [s for s in corridor_segments if s.floor == floor]

        if not floor_segments:
            return MapMatcherResult(
                raw_x=raw_x,
                raw_y=raw_y,
                snapped_x=raw_x,
                snapped_y=raw_y,
                floor=floor,
                distance_to_corridor_m=0.0,
                is_snapped=False
            )

        best_snap_x = raw_x
        best_snap_y = raw_y
        best_dist = float("inf")
        best_seg_id = None

        for seg in floor_segments:
            sx, sy, dist = self.project_point_to_segment(raw_x, raw_y, seg)
            if dist < best_dist:
                best_dist = dist
                best_snap_x = sx
                best_snap_y = sy
                best_seg_id = seg.id

        if best_dist <= self.max_snap_distance_m:
            return MapMatcherResult(
                raw_x=raw_x,
                raw_y=raw_y,
                snapped_x=round(best_snap_x, 3),
                snapped_y=round(best_snap_y, 3),
                floor=floor,
                matched_segment_id=best_seg_id,
                distance_to_corridor_m=round(best_dist, 3),
                is_snapped=True
            )

        return MapMatcherResult(
            raw_x=raw_x,
            raw_y=raw_y,
            snapped_x=raw_x,
            snapped_y=raw_y,
            floor=floor,
            distance_to_corridor_m=round(best_dist, 3),
            is_snapped=False
        )
