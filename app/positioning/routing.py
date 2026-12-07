import heapq
import json
import os
import numpy as np
from typing import List, Dict, Tuple, Any, Optional
from uuid import UUID
from sqlalchemy.orm import Session
from app.core.logging import logger

# ---------------------------------------------------------------------------
# Process-level corridor graph cache (built once, reused across all requests)
# ---------------------------------------------------------------------------
_graph_cache: Dict[str, Any] = {}

def load_corridors_config() -> Dict[str, Any]:
    """Loads building configuration from corridors.json."""
    config_path = os.path.join(os.path.dirname(__file__), "corridors.json")
    if os.path.exists(config_path):
        try:
            with open(config_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            logger.error(f"Error reading corridors.json: {e}")
    return {}

def get_corridor_segments(hospital_name: str, floor: int) -> List[Tuple[Tuple[float, float], Tuple[float, float]]]:
    """Returns the set of line segments defining the corridors on a given floor."""
    configs = load_corridors_config()
    key = "parul" if "parul" in hospital_name.lower() else "default"
    config = configs.get(key, configs.get("default", {}))
    
    # Fallback to defaults if no config found
    if not config:
        if key == "parul":
            return [
                ((13.5, 9.0), (13.5, 39.0)),
                ((45.5, 9.0), (45.5, 39.0)),
                ((13.5, 9.0), (45.5, 9.0)),
                ((13.5, 39.0), (45.5, 39.0))
            ]
        return [
            ((13.5, 9.0), (13.5, 39.0)),
            ((28.0, 9.0), (28.0, 39.0)),
            ((36.5, 9.0), (36.5, 39.0)),
            ((45.5, 9.0), (45.5, 39.0)),
            ((13.5, 9.0), (45.5, 9.0)),
            ((13.5, 39.0), (45.5, 39.0))
        ]
        
    segments = []
    for seg in config.get("corridor_segments", []):
        segments.append(((seg["ax"], seg["ay"]), (seg["bx"], seg["by"])))
    return segments

def project_point_to_segment(p: Tuple[float, float], a: Tuple[float, float], b: Tuple[float, float]) -> Tuple[float, float]:
    """Projects a point P onto the line segment AB, returning the closest point on the segment."""
    px, py = p
    ax, ay = a
    bx, by = b
    
    abx = bx - ax
    aby = by - ay
    
    apx = px - ax
    apy = py - ay
    
    ab_len_sq = abx**2 + aby**2
    if ab_len_sq == 0:
        return a
        
    t = (apx * abx + apy * aby) / ab_len_sq
    t = max(0.0, min(1.0, t))
    
    proj_x = ax + t * abx
    proj_y = ay + t * aby
    return round(float(proj_x), 2), round(float(proj_y), 2)

def get_corridor_graph(hospital_name: str) -> Dict[Tuple[float, float, int], List]:
    """Returns a cached corridor graph, building it from configuration or hardcoded fallbacks."""
    key = "parul" if "parul" in hospital_name.lower() else "default"
    if key not in _graph_cache:
        # Build dynamically from corridors.json if possible
        configs = load_corridors_config()
        config = configs.get(key, configs.get("default", {}))
        
        if config:
            floors = config.get("floors", [0, 1, 2, 3, 4] if key == "parul" else [0, 1, 2])
            segments = config.get("corridor_segments", [])
            transitions = config.get("transitions", [])
            
            graph: Dict[Tuple[float, float, int], List[Tuple[Tuple[float, float, int], float]]] = {}
            
            # Generate nodes and edges along segments in 0.5m steps
            for floor in floors:
                for seg in segments:
                    ax, ay = seg["ax"], seg["ay"]
                    bx, by = seg["bx"], seg["by"]
                    
                    L = np.sqrt((bx - ax)**2 + (by - ay)**2)
                    if L == 0:
                        continue
                        
                    num_steps = int(round(L / 0.5))
                    prev_node = None
                    
                    for k in range(num_steps + 1):
                        t = k / num_steps if num_steps > 0 else 0
                        x = ax + t * (bx - ax)
                        y = ay + t * (by - ay)
                        
                        node = (round(float(x), 1), round(float(y), 1), int(floor))
                        if node not in graph:
                            graph[node] = []
                            
                        if prev_node is not None and prev_node != node:
                            dist = round(float(np.sqrt((node[0] - prev_node[0])**2 + (node[1] - prev_node[1])**2)), 2)
                            if dist > 0:
                                graph[node].append((prev_node, dist))
                                graph[prev_node].append((node, dist))
                                
                        prev_node = node
            
            # Elevators/Stairs
            for tx in transitions:
                x, y = tx["x"], tx["y"]
                for f1 in floors:
                    for f2 in floors:
                        if f1 != f2:
                            n1 = (round(float(x), 1), round(float(y), 1), f1)
                            n2 = (round(float(x), 1), round(float(y), 1), f2)
                            if n1 in graph and n2 in graph:
                                df = abs(f1 - f2)
                                weight = df * 10.0
                                graph[n1].append((n2, weight))
            
            _graph_cache[key] = graph
            logger.info(f"Built and cached dynamically configured {key} corridor graph.")
        else:
            if key == "parul":
                _graph_cache[key] = build_parul_corridor_graph()
                logger.info("Built and cached hardcoded Parul corridor graph.")
            else:
                _graph_cache[key] = build_corridor_graph()
                logger.info("Built and cached hardcoded default hospital corridor graph.")
                
    return _graph_cache[key]

def snap_position_to_corridor(
    x: float,
    y: float,
    floor: int,
    hospital_name: str,
    max_snap_distance: float = 8.0
) -> Tuple[float, float]:
    """
    Snaps a position to the nearest point on any corridor segment on the active floor.
    This uses vector projection to achieve a continuous, smooth path snapping.
    """
    try:
        segments = get_corridor_segments(hospital_name, floor)
        best_x, best_y = x, y
        min_dist = float('inf')
        
        for a, b in segments:
            px, py = project_point_to_segment((x, y), a, b)
            dist = np.sqrt((px - x)**2 + (py - y)**2)
            if dist < min_dist:
                min_dist = dist
                best_x, best_y = px, py
                
        if min_dist <= max_snap_distance:
            return best_x, best_y
            
        logger.debug(f"Corridor snap skipped: snap distance {min_dist:.1f}m > limit {max_snap_distance}m")
    except Exception as e:
        logger.warning(f"Corridor snap failed: {e}")
    return x, y

def calculate_distance_3d(p1: Tuple[float, float, int], p2: Tuple[float, float, int], floor_height: float = 4.0) -> float:
    """Calculates 3D Euclidean distance between two points."""
    dx = p1[0] - p2[0]
    dy = p1[1] - p2[1]
    dz = (p1[2] - p2[2]) * floor_height
    return float(np.sqrt(dx**2 + dy**2 + dz**2))


def build_corridor_graph() -> Dict[Tuple[float, float, int], List[Tuple[Tuple[float, float, int], float]]]:
    """
    Constructs a 3D routing graph based strictly on the hospital corridors:
    - Vertical corridors: x = 13.5, 28.0, 36.5, 45.5 (y: 9.0 to 39.0)
    - Horizontal corridors: y = 9.0, 39.0 (x: 13.5 to 45.5)
    - Elevators / Stairs: (45.5, 36.0) [Lift 1], (45.5, 11.0) [Lift 2], (28.0, 9.0) [Stairs]
    """
    vertical_xs = [13.5, 28.0, 36.5, 45.5]
    horizontal_ys = [9.0, 39.0]
    
    graph: Dict[Tuple[float, float, int], List[Tuple[Tuple[float, float, int], float]]] = {}
    
    # 1. Generate nodes and horizontal/vertical segment connections
    for floor in [0, 1, 2]:
        # Vertical corridor lines
        for x in vertical_xs:
            ys = np.arange(9.0, 39.1, 0.5)
            for i, y in enumerate(ys):
                node = (round(float(x), 1), round(float(y), 1), int(floor))
                if node not in graph:
                    graph[node] = []
                if i > 0:
                    prev_node = (round(float(x), 1), round(float(ys[i-1]), 1), int(floor))
                    dist = round(float(y - ys[i-1]), 2)
                    graph[node].append((prev_node, dist))
                    graph[prev_node].append((node, dist))
                    
        # Horizontal corridor lines
        for y in horizontal_ys:
            xs = np.arange(13.5, 45.6, 0.5)
            for i, x in enumerate(xs):
                node = (round(float(x), 1), round(float(y), 1), int(floor))
                if node not in graph:
                    graph[node] = []
                if i > 0:
                    prev_node = (round(float(xs[i-1]), 1), round(float(y), 1), int(floor))
                    dist = round(float(x - xs[i-1]), 2)
                    graph[node].append((prev_node, dist))
                    graph[prev_node].append((node, dist))

    # 2. Add multi-floor elevator and stair connections
    transitions = [
        (45.5, 36.0),  # Lift 1 (top right)
        (45.5, 11.0),  # Lift 2 (bottom right)
        (28.0, 9.0)    # Stairs (bottom center)
    ]
    
    for tx, ty in transitions:
        # Fully interconnect elevator/stairs across all 3 floors
        for f1 in [0, 1, 2]:
            for f2 in [0, 1, 2]:
                if f1 != f2:
                    n1 = (round(float(tx), 1), round(float(ty), 1), f1)
                    n2 = (round(float(tx), 1), round(float(ty), 1), f2)
                    if n1 in graph and n2 in graph:
                        df = abs(f1 - f2)
                        weight = df * 10.0  # Equivalent wait/travel penalty in meters
                        graph[n1].append((n2, weight))
                        
    return graph

from app.database.models import Hospital

def build_parul_corridor_graph() -> Dict[Tuple[float, float, int], List[Tuple[Tuple[float, float, int], float]]]:
    """
    Constructs a 5-floor rectangular corridor network for Parul University:
    - Vertical: x = 13.5, 45.5 (y: 9.0 to 39.0)
    - Horizontal: y = 9.0, 39.0 (x: 13.5 to 45.5)
    - Elevators/Stairs: (45.5, 36.0) [Lift 1], (45.5, 11.0) [Lift 2], (28.0, 9.0) [Stairs]
    """
    vertical_xs = [13.5, 45.5]
    horizontal_ys = [9.0, 39.0]
    
    graph: Dict[Tuple[float, float, int], List[Tuple[Tuple[float, float, int], float]]] = {}
    
    # 1. Generate nodes and horizontal/vertical segment connections (5 floors: 0, 1, 2, 3, 4)
    for floor in [0, 1, 2, 3, 4]:
        # Vertical corridor lines
        for x in vertical_xs:
            ys = np.arange(9.0, 39.1, 0.5)
            for i, y in enumerate(ys):
                node = (round(float(x), 1), round(float(y), 1), int(floor))
                if node not in graph:
                    graph[node] = []
                if i > 0:
                    prev_node = (round(float(x), 1), round(float(ys[i-1]), 1), int(floor))
                    dist = round(float(y - ys[i-1]), 2)
                    graph[node].append((prev_node, dist))
                    graph[prev_node].append((node, dist))
                    
        # Horizontal corridor lines
        for y in horizontal_ys:
            xs = np.arange(13.5, 45.6, 0.5)
            for i, x in enumerate(xs):
                node = (round(float(x), 1), round(float(y), 1), int(floor))
                if node not in graph:
                    graph[node] = []
                if i > 0:
                    prev_node = (round(float(xs[i-1]), 1), round(float(y), 1), int(floor))
                    dist = round(float(x - xs[i-1]), 2)
                    graph[node].append((prev_node, dist))
                    graph[prev_node].append((node, dist))

    # 2. Add Elevator / Stairs transitions across all 5 floors
    transitions = [
        (45.5, 36.0), # Lift 1 (top right)
        (45.5, 11.0), # Lift 2 (bottom right)
        (28.0, 9.0)   # Stairs (bottom center)
    ]
    
    for tx, ty in transitions:
        for f1 in range(5):
            for f2 in range(5):
                if f1 != f2:
                    n1 = (round(float(tx), 1), round(float(ty), 1), f1)
                    n2 = (round(float(tx), 1), round(float(ty), 1), f2)
                    if n1 in graph and n2 in graph:
                        df = abs(f1 - f2)
                        weight = df * 10.0
                        graph[n1].append((n2, weight))
                        
    return graph

def find_nearest_corridor_node(
    coords: Tuple[float, float, int], 
    graph: Dict[Tuple[float, float, int], Any]
) -> Tuple[float, float, int]:
    """Snaps an arbitrary coordinate to the closest corridor graph node."""
    nodes = list(graph.keys())
    
    # Filter nodes on the same floor first
    same_floor_nodes = [n for n in nodes if n[2] == coords[2]]
    candidates = same_floor_nodes if same_floor_nodes else nodes
    
    distances = [
        np.sqrt((n[0] - coords[0])**2 + (n[1] - coords[1])**2)
        for n in candidates
    ]
    min_idx = int(np.argmin(distances))
    return candidates[min_idx]

def calculate_dijkstra_path(
    db: Session,
    hospital_id: UUID,
    start: Tuple[float, float, int],
    end: Tuple[float, float, int]
) -> Tuple[List[Tuple[float, float, int]], float]:
    """
    Calculates the shortest path using Dijkstra's algorithm along corridors.
    Snaps the start and end coordinates to the corridor network, calculates the
    shortest corridor path, and returns the list of points.
    """
    # Check if the active hospital name contains "parul" to toggle the rectangular graph
    hosp = db.query(Hospital).filter(Hospital.id == hospital_id).first()
    graph = get_corridor_graph(hosp.name if hosp else "default")
    
    # Check if start and end are on the same corridor segment on the same floor
    if start[2] == end[2]:
        start_2d = (start[0], start[1])
        end_2d = (end[0], end[1])
        segments = get_corridor_segments(hosp.name if hosp else "default", start[2])
        for a, b in segments:
            proj_start = project_point_to_segment(start_2d, a, b)
            proj_end = project_point_to_segment(end_2d, a, b)
            
            dist_start = np.sqrt((proj_start[0] - start_2d[0])**2 + (proj_start[1] - start_2d[1])**2)
            dist_end = np.sqrt((proj_end[0] - end_2d[0])**2 + (proj_end[1] - end_2d[1])**2)
            
            if dist_start < 0.1 and dist_end < 0.1:
                logger.info(f"Start {start} and end {end} are on the same segment. Navigating directly.")
                return [start, end], calculate_distance_3d(start, end)
                
    # Snap start/end coordinates to the corridor network
    start_node = find_nearest_corridor_node(start, graph)
    end_node = find_nearest_corridor_node(end, graph)
    
    if start_node == end_node:
        return [start, end], calculate_distance_3d(start, end)
        
    # Run Dijkstra
    distances = {node: float('inf') for node in graph}
    distances[start_node] = 0.0
    previous = {}
    pq = [(0.0, start_node)]
    
    target_reached = False
    
    while pq:
        current_dist, u = heapq.heappop(pq)
        
        if current_dist > distances[u]:
            continue
            
        if u == end_node:
            target_reached = True
            break
            
        for v, weight in graph[u]:
            alt = current_dist + weight
            if alt < distances[v]:
                distances[v] = alt
                previous[v] = u
                heapq.heappush(pq, (alt, v))
                
    if not target_reached:
        logger.warning(f"No path found in corridor network between {start_node} and {end_node}. Returning direct path.")
        return [start, end], calculate_distance_3d(start, end)
        
    # Reconstruct path
    path_nodes = []
    curr = end_node
    while curr in previous:
        path_nodes.append(curr)
        curr = previous[curr]
    path_nodes.append(start_node)
    path_nodes.reverse()
    
    # Prepend and append exact start/end points
    final_path = [start] + path_nodes + [end]
    
    # Deduplicate consecutive identical nodes
    deduped_path = []
    for pt in final_path:
        if not deduped_path or deduped_path[-1] != pt:
            deduped_path.append(pt)
            
    # Calculate exact distance along path
    total_distance = 0.0
    for i in range(len(deduped_path) - 1):
        total_distance += calculate_distance_3d(deduped_path[i], deduped_path[i+1])
        
    return deduped_path, total_distance
